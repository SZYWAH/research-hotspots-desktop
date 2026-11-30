import { SIDERA_RECORD_LOCATOR_UNAVAILABLE_MESSAGE } from "../lib/sideraRecordNavigation";

export function InstitutionRecordNavigationAction({ locator, onOpen, label = "核对原始记录" }: {
  locator?: string | null;
  onOpen: () => void;
  label?: string;
}) {
  return locator
    ? <button type="button" onClick={onOpen}>{label}</button>
    : <small>{SIDERA_RECORD_LOCATOR_UNAVAILABLE_MESSAGE}</small>;
}
