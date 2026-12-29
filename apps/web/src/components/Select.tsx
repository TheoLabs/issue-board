import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { createPortal } from 'react-dom';

export interface SelectOption {
  value: string;
  label: string;
}

/** 메뉴 최대 높이 — styles.css의 .dropdown-menu max-height와 같다. */
const MENU_MAX_HEIGHT = 280;

/**
 * 커스텀 드롭다운. 메뉴는 `document.body`로 포털 렌더링해 트리거 기준으로 fixed 배치한다.
 * 트리거 안에 절대배치하면 overflow가 걸린 조상(예: 가로 스크롤 표 `.table-scroll`)에
 * 잘린다 — overflow-x:auto면 세로도 잘리기 때문이다. 아래 공간이 모자라면 위로 연다.
 * 바깥 클릭·Escape·스크롤·창 크기 변경으로 닫힌다(fixed 위치가 트리거에서 떨어지지 않도록).
 * 포털이어도 React 이벤트는 React 트리를 따라 버블링되므로 아래 stopPropagation이 그대로 막는다.
 */
export function Select({
  value,
  options,
  onChange,
  ariaLabel,
  minWidth,
  triggerClassName,
}: {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  ariaLabel?: string;
  /** 트리거 최소 너비(px). 값에 따라 폭이 흔들리는 걸 막는다 */
  minWidth?: number;
  /** 트리거에 덧붙일 클래스 (상태 색 tint 등) */
  triggerClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState<CSSProperties | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);

  // 열릴 때 트리거 위치로 메뉴 좌표를 정한다(페인트 전에 — 깜빡임 방지).
  useLayoutEffect(() => {
    if (!open || !triggerRef.current) {
      setMenuStyle(null);
      return;
    }
    const r = triggerRef.current.getBoundingClientRect();
    const below = window.innerHeight - r.bottom;
    const needed = Math.min(MENU_MAX_HEIGHT, options.length * 34 + 10);
    const openUp = below < needed + 8 && r.top > below;
    setMenuStyle({
      position: 'fixed',
      left: r.left,
      minWidth: r.width,
      ...(openUp
        ? { top: 'auto', bottom: window.innerHeight - r.top + 4 }
        : { top: r.bottom + 4 }),
    });
  }, [open, options.length]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || menuRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    // 메뉴 자체의 스크롤(옵션이 많을 때)은 닫지 않는다.
    const onScroll = (e: Event) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    const onResize = () => setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  const current = options.find((o) => o.value === value);

  return (
    // 부모 행(예: 테이블 행)의 클릭 핸들러로 이벤트가 새는 것을 막는다.
    <div className="dropdown" ref={ref} onClick={(e) => e.stopPropagation()}>
      <button
        ref={triggerRef}
        type="button"
        className={`dropdown-trigger${open ? ' open' : ''}${
          triggerClassName ? ` ${triggerClassName}` : ''
        }`}
        style={minWidth ? { minWidth } : undefined}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="dropdown-value">{current?.label ?? ''}</span>
        <span className="dropdown-caret" aria-hidden="true">
          ▾
        </span>
      </button>
      {open &&
        menuStyle &&
        createPortal(
          <ul
            ref={menuRef}
            className="dropdown-menu"
            role="listbox"
            style={menuStyle}
            onClick={(e) => e.stopPropagation()}
          >
            {options.map((o) => (
              <li
                key={o.value}
                role="option"
                aria-selected={o.value === value}
                className={`dropdown-item${o.value === value ? ' selected' : ''}`}
                onClick={() => {
                  onChange(o.value);
                  setOpen(false);
                }}
              >
                {o.label}
              </li>
            ))}
          </ul>,
          document.body,
        )}
    </div>
  );
}
