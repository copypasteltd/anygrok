import {describe,it,expect,vi} from "vitest";
import {restoreDialogFocus} from "./focus-restoration";
describe("controlled modal opener focus restoration",()=>{
 it("restores connected opener without moving scroll",()=>{const target={isConnected:true,matches:vi.fn(()=>false),focus:vi.fn()};expect(restoreDialogFocus(target)).toBe(true);expect(target.focus).toHaveBeenCalledWith({preventScroll:true});});
 it.each([null,{isConnected:false,matches:()=>false,focus:vi.fn()},{isConnected:true,matches:()=>true,focus:vi.fn()}])("does not focus missing removed or disabled opener",target=>{expect(restoreDialogFocus(target)).toBe(false);if(target)expect(target.focus).not.toHaveBeenCalled();});
});
