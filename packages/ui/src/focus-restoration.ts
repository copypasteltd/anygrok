/** Restore only the connected, enabled original opener; never invent a different focus target. */
export interface DialogFocusTarget { isConnected: boolean; matches(selector:string):boolean; focus(options?:FocusOptions):void; }
export function restoreDialogFocus(target:DialogFocusTarget|null):boolean { if(!target?.isConnected || target.matches(':disabled,[aria-disabled="true"]')) return false; target.focus({preventScroll:true});return true; }
