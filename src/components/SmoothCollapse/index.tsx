import type { ReactNode } from 'react';

export interface SmoothCollapseProps {
  isOpen: boolean;
  children: ReactNode;
  reduceMotion?: boolean;
  className?: string;
}

const EASE_FLOW = 'cubic-bezier(0.22, 1, 0.36, 1)';
const DURATION_MS = 320;

/**
 * Reusable CSS Grid 0fr <-> 1fr smooth accordion collapse wrapper.
 * Keeps collapsed content unclickable & hidden from keyboard/AT via `inert` + `aria-hidden`
 * while preserving full 320ms smooth expand and collapse transitions.
 */
export function SmoothCollapse({
  isOpen,
  children,
  reduceMotion = false,
  className = '',
}: SmoothCollapseProps) {
  const outerTransition = reduceMotion
    ? 'none'
    : isOpen
      ? `grid-template-rows ${DURATION_MS}ms ${EASE_FLOW}, opacity 260ms ease-out 40ms, visibility 0ms linear 0ms`
      : `grid-template-rows ${DURATION_MS}ms ${EASE_FLOW}, opacity 200ms ease-out 0ms, visibility 0ms linear ${DURATION_MS}ms`;

  const innerTransition = reduceMotion
    ? 'none'
    : `transform ${DURATION_MS}ms ${EASE_FLOW}`;

  return (
    <div
      aria-hidden={!isOpen}
      inert={!isOpen}
      className={`grid motion-reduce:!transition-none ${className}`}
      style={{
        gridTemplateRows: isOpen ? '1fr' : '0fr',
        opacity: isOpen ? 1 : 0,
        visibility: isOpen ? 'visible' : 'hidden',
        transition: outerTransition,
      }}
    >
      <div
        className="min-h-0 overflow-hidden motion-reduce:!transition-none motion-reduce:!transform-none"
        style={{
          transform: isOpen ? 'translateY(0)' : 'translateY(-4px)',
          transition: innerTransition,
        }}
      >
        {children}
      </div>
    </div>
  );
}

export default SmoothCollapse;
