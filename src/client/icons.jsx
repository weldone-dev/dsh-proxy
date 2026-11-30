/**
 * Sidebar glyph for the proxy panel. Uses the shared icon set so the row follows
 * the active theme instead of carrying its own palette.
 */
import React from 'react'
import { IconGlobeOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'

/**
 * @param {{ size?: number, active?: boolean }} props - sidebar icon inputs.
 * @returns {React.JSX.Element} the glyph.
 */
export function ProxyGlyph({ size, active }) {
  return (
    <span className="px-glyph" data-active={active === true ? 'true' : 'false'}>
      <IconGlobeOutlineRegular size={size ?? 16} />
    </span>
  )
}
