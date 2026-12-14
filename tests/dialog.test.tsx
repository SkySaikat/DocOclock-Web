// @vitest-environment jsdom
import React from 'react';
import {describe,it,expect,vi} from 'vitest';
import {render,fireEvent} from '@testing-library/react';
import {useDialogFocus} from '../hooks/useDialogFocus';
function Dialog({onClose}:{onClose:()=>void}) {const ref=useDialogFocus(true,onClose);return <div ref={ref} role="dialog"><button>First</button><button>Last</button></div>;}
describe('modal keyboard navigation',()=>{
 it('traps Tab, handles Escape and restores the opener',()=>{
  const opener=document.createElement('button');document.body.append(opener);opener.focus();
  const close=vi.fn(),view=render(<Dialog onClose={close}/>), first=view.getByText('First'), last=view.getByText('Last');
  expect(document.activeElement).toBe(first);
  fireEvent.keyDown(first,{key:'Tab',shiftKey:true});expect(document.activeElement).toBe(last);
  fireEvent.keyDown(last,{key:'Tab'});expect(document.activeElement).toBe(first);
  fireEvent.keyDown(first,{key:'Escape'});expect(close).toHaveBeenCalledOnce();
  view.unmount();expect(document.activeElement).toBe(opener);opener.remove();
 });
});
