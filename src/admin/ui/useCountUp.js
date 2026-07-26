import { useEffect, useRef, useState } from 'react';

// 数字滚动:值变化时从旧值缓动到新值(~500ms, easeOutCubic)。
// 尊重系统「减弱动效」;非有限值原样返回。
export default function useCountUp(value, { duration = 500 } = {}) {
  const [display, setDisplay] = useState(value);
  const fromRef = useRef(value);
  const rafRef = useRef(null);

  useEffect(() => {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      setDisplay(value);
      fromRef.current = value;
      return undefined;
    }
    const reduced = typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const from = typeof fromRef.current === 'number' ? fromRef.current : 0;
    if (reduced || from === value) {
      setDisplay(value);
      fromRef.current = value;
      return undefined;
    }
    const t0 = performance.now();
    function tick(now) {
      const p = Math.min(1, (now - t0) / duration);
      const eased = 1 - (1 - p) ** 3;
      setDisplay(Math.round(from + (value - from) * eased));
      if (p < 1) rafRef.current = requestAnimationFrame(tick);
      else fromRef.current = value;
    }
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [value, duration]);

  return display;
}
