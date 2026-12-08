import React, { useRef, useState } from 'react'
import { createPortal } from 'react-dom'

interface HoverTooltipProps {
  label: string
  children: React.ReactNode
}

/** Styled tooltip shown below its child on hover or keyboard focus. Portalled so containers
 *  that clip their overflow (e.g. kanban column headers) don't cut it off. */
const HoverTooltip: React.FC<HoverTooltipProps> = ({ label, children }) => {
  const ref = useRef<HTMLSpanElement>(null)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)

  const show = () => {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return
    // Centred under the child, kept inside the window
    setPos({ top: r.bottom + 8, left: Math.min(Math.max(r.left + r.width / 2, 80), window.innerWidth - 80) })
  }
  const hide = () => setPos(null)

  return (
    <span
      ref={ref}
      className="inline-flex"
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      onClick={hide}
    >
      {children}
      {pos && createPortal(
        <div
          role="tooltip"
          className="fixed z-[70] -translate-x-1/2 whitespace-nowrap rounded-md border border-border bg-card px-2.5 py-1.5 text-[11px] font-semibold text-foreground shadow-xl animate-fade-in pointer-events-none"
          style={{ top: pos.top, left: pos.left }}
        >
          <span className="absolute -top-1 left-1/2 h-2 w-2 -translate-x-1/2 rotate-45 border-l border-t border-border bg-card" />
          {label}
        </div>,
        document.body,
      )}
    </span>
  )
}

export default HoverTooltip
