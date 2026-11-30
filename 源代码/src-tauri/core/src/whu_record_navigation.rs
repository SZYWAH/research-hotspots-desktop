//! Reading navigation is not paper identity, API transport or full-text evidence.
//! Only this allowlisted institution route may become an opaque record locator.
use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};
use url::Url;

pub const WHU_PRIMO_HOST: &str = "whu-primo.hosted.exlibrisgroup.com.cn";
pub const RECORD_URL_REJECTED: &str = "SIDERA_WHU_RECORD_URL_REJECTED";
pub const RECORD_NAVIGATION_UNAVAILABLE: &str = "SIDERA_WHU_RECORD_NAVIGATION_UNAVAILABLE";
pub const RECORD_NAVIGATION_AMBIGUOUS: &str = "SIDERA_WHU_RECORD_NAVIGATION_AMBIGUOUS";

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
pub enum WhuPrimoContext {
    L,
    PC,
}

impl WhuPrimoContext {
    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "L" => Some(Self::L),
            "PC" => Some(Self::PC),
            _ => None,
        }
    }

    pub const fn as_str(self) -> &'static str {
        match self {
            Self::L => "L",
            Self::PC => "PC",
        }
    }
}

/// Internal only: never serialized into candidates, sessions or the Agent bridge.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct WhuRecordNavigation {
    pub primo_record_id: String,
    /// The response's explicit display identifier, not a guessed TN_ prefix.
    pub display_record_id: Option<String>,
    pub context: Option<WhuPrimoContext>,
    pub reading_url: Option<String>,
    pub ambiguous: bool,
}

#[derive(Clone, Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WhuObservedRecordLink {
    pub record_id: String,
    #[serde(default)]
    pub display_record_id: Option<String>,
    #[serde(default)]
    pub context: Option<WhuPrimoContext>,
    #[serde(default)]
    pub url: Option<String>,
}

/// An allowlisted projection of the task-owned official page, navigation only.
#[derive(Clone, Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WhuNavigationObservation {
    pub page_url: String,
    pub records: Vec<WhuObservedRecordLink>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct WhuNavigationGeneration {
    pub task_id: String,
    pub epoch: u64,
    pub task_sequence: u64,
    pub webview_generation: u64,
}

pub fn whu_navigation_generation_is_current(
    expected: &WhuNavigationGeneration,
    current: &WhuNavigationGeneration,
    task_is_current: bool,
) -> bool {
    task_is_current && expected == current
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct WhuReadingTarget {
    pub url: String,
    pub record_id: String,
    pub context: Option<WhuPrimoContext>,
}

fn valid_id(value: &str) -> bool {
    !value.is_empty()
        && value.chars().count() <= 256
        && !value
            .chars()
            .any(|ch| ch.is_control() || ch.is_whitespace())
}

fn official_url(value: &str) -> Option<Url> {
    if value.len() > 2_048
        || value
            .chars()
            .any(|ch| ch.is_control() || ch.is_whitespace())
    {
        return None;
    }
    let url = Url::parse(value).ok()?;
    (url.scheme() == "https"
        && url.host_str() == Some(WHU_PRIMO_HOST)
        && url.username().is_empty()
        && url.password().is_none()
        && url.port().is_none()
        && url.fragment().is_none())
    .then_some(url)
}

fn navigation_parameters(url: &Url) -> Option<BTreeMap<String, String>> {
    let mut parameters = BTreeMap::new();
    for (key, value) in url.query_pairs() {
        let key = key.to_ascii_lowercase();
        // Known search-only presentation parameters may be omitted. Unknown
        // parameters (including authentication material) fail closed, not logged.
        if matches!(
            key.as_str(),
            "query" | "sortby" | "facet" | "offset" | "showpnx" | "mode"
        ) {
            continue;
        }
        if !matches!(
            key.as_str(),
            "docid" | "context" | "vid" | "search_scope" | "tab" | "lang" | "adaptor" | "fn"
        ) || value.is_empty()
            || value.chars().count() > 256
            || value.chars().any(char::is_control)
            || parameters.insert(key, value.into_owned()).is_some()
        {
            return None;
        }
    }
    Some(parameters)
}

fn path_record_id(value: &str) -> Option<String> {
    // form decoding with literal path '+' preserved, exactly once.
    let encoded = format!("id={}", value.replace('+', "%2B").replace('&', "%26"));
    let (_, decoded) = url::form_urlencoded::parse(encoded.as_bytes()).next()?;
    valid_id(&decoded).then(|| decoded.into_owned())
}

pub fn validate_whu_record_reading_url(value: &str) -> Result<WhuReadingTarget, &'static str> {
    let mut url = official_url(value).ok_or(RECORD_URL_REJECTED)?;
    let parameters = navigation_parameters(&url).ok_or(RECORD_URL_REJECTED)?;
    let context = parameters
        .get("context")
        .map(|value| WhuPrimoContext::parse(value).ok_or(RECORD_URL_REJECTED))
        .transpose()?;
    let classic = url.path() == "/primo_library/libweb/action/dlDisplay.do";
    let record_id = if url.path() == "/primo-explore/fulldisplay" || classic {
        if !parameters.get("vid").is_some_and(|value| valid_id(value))
            || (!classic && context.is_none())
            || parameters
                .get("fn")
                .is_some_and(|value| value != "permalink")
        {
            return Err(RECORD_URL_REJECTED);
        }
        parameters
            .get("docid")
            .filter(|value| valid_id(value))
            .cloned()
            .ok_or(RECORD_URL_REJECTED)?
    } else {
        let segments = url
            .path_segments()
            .ok_or(RECORD_URL_REJECTED)?
            .collect::<Vec<_>>();
        if segments.len() != 4
            || segments[0] != "permalink"
            || segments[1] != "f"
            || !valid_id(segments[2])
            || !parameters.is_empty()
        {
            return Err(RECORD_URL_REJECTED);
        }
        path_record_id(segments[3]).ok_or(RECORD_URL_REJECTED)?
    };
    url.set_query(None);
    if !parameters.is_empty() {
        let mut query = url.query_pairs_mut();
        for (key, value) in parameters {
            query.append_pair(
                if classic && key == "docid" {
                    "docId"
                } else {
                    &key
                },
                &value,
            );
        }
    }
    Ok(WhuReadingTarget {
        url: url.to_string(),
        record_id,
        context,
    })
}

fn context_matches(expected: Option<WhuPrimoContext>, observed: Option<WhuPrimoContext>) -> bool {
    expected
        .zip(observed)
        .is_none_or(|(expected, observed)| expected == observed)
}

fn identity_matches(navigation: &WhuRecordNavigation, record_id: &str) -> bool {
    record_id == navigation.primo_record_id
        || navigation.display_record_id.as_deref() == Some(record_id)
}

/// Prefer an explicit official response permalink. Ambiguity never creates a URL.
pub fn set_whu_record_reading_links(navigation: &mut WhuRecordNavigation, links: &[String]) {
    let urls = links
        .iter()
        .filter_map(|link| {
            let target = validate_whu_record_reading_url(link).ok()?;
            (identity_matches(navigation, &target.record_id)
                && context_matches(navigation.context, target.context))
            .then_some(target.url)
        })
        .collect::<BTreeSet<_>>();
    navigation.ambiguous = urls.len() > 1;
    navigation.reading_url = (urls.len() == 1).then(|| urls.into_iter().next()).flatten();
}

fn observed_view_parameters(page_url: &str) -> Option<BTreeMap<String, String>> {
    let url = official_url(page_url)?;
    if !matches!(
        url.path(),
        "/primo-explore/search" | "/primo-explore/fulldisplay"
    ) {
        return None;
    }
    let parameters = navigation_parameters(&url)?;
    // Construction requires all view/scope parameters to have been observed.
    for key in ["vid", "search_scope", "tab"] {
        if !parameters.get(key).is_some_and(|value| valid_id(value)) {
            return None;
        }
    }
    Some(parameters)
}

pub fn supplement_whu_record_navigation(
    navigation: &mut WhuRecordNavigation,
    observation: &WhuNavigationObservation,
) -> Result<(), &'static str> {
    let page = official_url(&observation.page_url).ok_or(RECORD_NAVIGATION_UNAVAILABLE)?;
    if !matches!(
        page.path(),
        "/primo-explore/search" | "/primo-explore/fulldisplay"
    ) || navigation_parameters(&page).is_none()
        || !valid_id(&navigation.primo_record_id)
        || observation.records.len() > 200
    {
        return Err(RECORD_NAVIGATION_UNAVAILABLE);
    }
    if navigation.ambiguous {
        return Err(RECORD_NAVIGATION_AMBIGUOUS);
    }
    if navigation.reading_url.is_some() {
        return Ok(());
    }
    let mut urls = BTreeSet::new();
    for link in &observation.records {
        if !identity_matches(navigation, &link.record_id)
            || !context_matches(navigation.context, link.context)
        {
            continue;
        }
        if let Some(raw) = link.url.as_deref() {
            let Ok(target) = validate_whu_record_reading_url(raw) else {
                continue;
            };
            let mapping_matches = identity_matches(navigation, &target.record_id)
                || link.display_record_id.as_deref() == Some(target.record_id.as_str());
            if mapping_matches && context_matches(navigation.context, target.context) {
                urls.insert(target.url);
            }
        } else if let (Some(display_id), Some(context), Some(view)) = (
            link.display_record_id.as_deref().filter(|id| valid_id(id)),
            link.context.or(navigation.context),
            observed_view_parameters(&observation.page_url),
        ) {
            // Only an observed per-record mapping permits construction. Never
            // prepend TN_, copy sourcerecordid, or infer L/PC from adaptor text.
            let mut url = Url::parse(&format!(
                "https://{WHU_PRIMO_HOST}/primo-explore/fulldisplay"
            ))
            .expect("constant official URL");
            {
                let mut query = url.query_pairs_mut();
                query
                    .append_pair("docid", display_id)
                    .append_pair("context", context.as_str());
                for key in ["vid", "search_scope", "tab", "lang"] {
                    if let Some(value) = view.get(key) {
                        query.append_pair(key, value);
                    }
                }
            }
            if let Ok(target) = validate_whu_record_reading_url(url.as_str()) {
                urls.insert(target.url);
            }
        }
    }
    match urls.len() {
        0 => Err(RECORD_NAVIGATION_UNAVAILABLE),
        1 => {
            navigation.reading_url = urls.into_iter().next();
            Ok(())
        }
        _ => {
            navigation.ambiguous = true;
            Err(RECORD_NAVIGATION_AMBIGUOUS)
        }
    }
}

#[cfg(test)]
mod whu_record_navigation_tests {
    use super::*;

    fn display(id: &str, context: &str) -> String {
        let mut url = Url::parse(&format!(
            "https://{WHU_PRIMO_HOST}/primo-explore/fulldisplay"
        ))
        .unwrap();
        url.query_pairs_mut()
            .append_pair("docid", id)
            .append_pair("context", context)
            .append_pair("vid", "observed-view");
        url.to_string()
    }

    fn navigation() -> WhuRecordNavigation {
        WhuRecordNavigation {
            primo_record_id: "source-1".into(),
            context: Some(WhuPrimoContext::PC),
            ..Default::default()
        }
    }

    fn observation(links: Vec<WhuObservedRecordLink>) -> WhuNavigationObservation {
        WhuNavigationObservation {
            page_url: format!("https://{WHU_PRIMO_HOST}/primo-explore/search?vid=observed-view&tab=observed-tab&search_scope=observed-scope"),
            records: links,
        }
    }

    #[test]
    fn reading_routes_keep_parameters_and_exact_encoded_identity() {
        for context in ["L", "PC"] {
            let target =
                validate_whu_record_reading_url(&display("record:/+&汉字", context)).unwrap();
            assert_eq!(target.record_id, "record:/+&汉字");
            assert_eq!(target.context, WhuPrimoContext::parse(context));
            assert_eq!(
                validate_whu_record_reading_url(&target.url).unwrap(),
                target
            );
        }
        let permalink = format!("https://{WHU_PRIMO_HOST}/permalink/f/observed-view/record%2B1");
        assert_eq!(
            validate_whu_record_reading_url(&permalink)
                .unwrap()
                .record_id,
            "record+1"
        );
        let permalink = format!("https://{WHU_PRIMO_HOST}/permalink/f/observed-view/record+1&part");
        assert_eq!(
            validate_whu_record_reading_url(&permalink)
                .unwrap()
                .record_id,
            "record+1&part"
        );
        let classic = format!("https://{WHU_PRIMO_HOST}/primo_library/libweb/action/dlDisplay.do?vid=observed-view&docId=source-1&fn=permalink");
        assert_eq!(
            validate_whu_record_reading_url(&classic).unwrap().record_id,
            "source-1"
        );
    }

    #[test]
    fn unsafe_and_incomplete_routes_never_open_in_either_mode() {
        let good = display("source-1", "PC");
        for raw in [
            format!("https://{WHU_PRIMO_HOST}/primo_library/libweb/webservices/rest/primo-explore/v1/pnxs/source-1"),
            good.replace("https:", "http:"), good.replace(WHU_PRIMO_HOST, "vendor.example"),
            good.replace(WHU_PRIMO_HOST, &format!("{WHU_PRIMO_HOST}.evil.example")),
            good.replace("https://", "https://user:password@"),
            good.replace(WHU_PRIMO_HOST, &format!("{WHU_PRIMO_HOST}:8443")),
            format!("{good}&token=redacted"), format!("{good}&ticket=redacted"),
            format!("{good}&cookie=redacted"), format!("{good}&access_token=redacted"),
            format!("{good}&docid=other"), format!("{good}#redirect"),
            good.replace("context=PC", "context=X"), good.replace("&vid=observed-view", ""),
            good.replace("context=PC&", ""),
        ] {
            assert!(validate_whu_record_reading_url(&raw).is_err());
        }
    }

    #[test]
    fn response_link_needs_exact_identity_and_context() {
        let mut nav = navigation();
        set_whu_record_reading_links(
            &mut nav,
            &[display("other", "PC"), display("source-1", "L")],
        );
        assert!(nav.reading_url.is_none());
        set_whu_record_reading_links(&mut nav, &[display("source-1", "PC")]);
        assert!(nav.reading_url.is_some());
    }

    #[test]
    fn dom_mapping_is_exact_not_guessed_or_order_dependent() {
        let link = WhuObservedRecordLink {
            record_id: "source-1".into(),
            display_record_id: Some("observed-display-1".into()),
            context: Some(WhuPrimoContext::PC),
            url: Some(display("observed-display-1", "PC")),
        };
        let mut nav = navigation();
        supplement_whu_record_navigation(&mut nav, &observation(vec![link.clone()])).unwrap();
        assert_eq!(
            validate_whu_record_reading_url(nav.reading_url.as_ref().unwrap())
                .unwrap()
                .record_id,
            "observed-display-1"
        );
        let mut mismatch = link.clone();
        mismatch.record_id = "other".into();
        let mut nav = navigation();
        assert_eq!(
            supplement_whu_record_navigation(&mut nav, &observation(vec![mismatch])),
            Err(RECORD_NAVIGATION_UNAVAILABLE)
        );
        let mut conflict = link.clone();
        conflict.url = Some(display("other-display", "PC"));
        conflict.display_record_id = Some("other-display".into());
        for links in [vec![link.clone(), conflict.clone()], vec![conflict, link]] {
            let mut nav = navigation();
            assert_eq!(
                supplement_whu_record_navigation(&mut nav, &observation(links)),
                Err(RECORD_NAVIGATION_AMBIGUOUS)
            );
            assert!(nav.reading_url.is_none());
        }
    }

    #[test]
    fn construction_requires_observed_record_mapping_and_view() {
        let link = WhuObservedRecordLink {
            record_id: "source-1".into(),
            display_record_id: Some("exact-display-1".into()),
            context: Some(WhuPrimoContext::PC),
            url: None,
        };
        let mut nav = navigation();
        supplement_whu_record_navigation(&mut nav, &observation(vec![link.clone()])).unwrap();
        assert!(nav
            .reading_url
            .as_ref()
            .unwrap()
            .contains("docid=exact-display-1"));
        for missing in [
            "vid=observed-view&",
            "tab=observed-tab&",
            "&search_scope=observed-scope",
        ] {
            let mut observed = observation(vec![link.clone()]);
            observed.page_url = observed.page_url.replace(missing, "");
            assert!(supplement_whu_record_navigation(&mut navigation(), &observed).is_err());
        }
        let mut unmapped = link;
        unmapped.display_record_id = None;
        assert!(
            supplement_whu_record_navigation(&mut navigation(), &observation(vec![unmapped]))
                .is_err()
        );
    }

    #[test]
    fn cancellation_and_each_generation_component_reject_late_navigation() {
        let expected = WhuNavigationGeneration {
            task_id: "task-1".into(),
            epoch: 2,
            task_sequence: 3,
            webview_generation: 4,
        };
        assert!(whu_navigation_generation_is_current(
            &expected, &expected, true
        ));
        assert!(!whu_navigation_generation_is_current(
            &expected, &expected, false
        ));
        for current in [
            WhuNavigationGeneration {
                task_id: "task-2".into(),
                ..expected.clone()
            },
            WhuNavigationGeneration {
                epoch: 5,
                ..expected.clone()
            },
            WhuNavigationGeneration {
                task_sequence: 5,
                ..expected.clone()
            },
            WhuNavigationGeneration {
                webview_generation: 5,
                ..expected.clone()
            },
        ] {
            assert!(!whu_navigation_generation_is_current(
                &expected, &current, true
            ));
        }
    }
}
