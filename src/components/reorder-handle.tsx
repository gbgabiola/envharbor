import { useEffect, useId, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronsDown, ChevronsUp, GripVertical } from 'lucide-react';
import { Button } from './ui/button';

export function ReorderHandle({
  id,
  name,
  group,
  ids,
  disabled,
  onMove,
}: {
  id: string;
  name: string;
  group: string;
  ids: string[];
  disabled: boolean;
  onMove: (id: string, destination: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const cleanup = useRef<(() => void) | null>(null);
  const suppressClick = useRef(false);
  const menuId = useId();
  const index = ids.indexOf(id);
  useEffect(() => () => cleanup.current?.(), []);
  useEffect(() => {
    if (disabled) {
      cleanup.current?.();
      setOpen(false);
    }
  }, [disabled]);
  useEffect(() => {
    if (!open) return;
    queueMicrotask(() =>
      root.current
        ?.querySelector<HTMLElement>('.order-move-menu')
        ?.scrollIntoView?.({ block: 'nearest' }),
    );
    const close = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);
  function move(destination: number) {
    setOpen(false);
    if (!disabled) onMove(id, destination);
  }
  return (
    <div
      className="order-handle-wrap"
      ref={root}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className={'order-handle' + (dragging ? ' dragging' : '')}
        data-order-handle
        aria-label={'Reorder ' + name}
        aria-describedby="organize-instructions"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={disabled}
        onClick={() => {
          if (suppressClick.current) {
            suppressClick.current = false;
            return;
          }
          setOpen(!open);
        }}
        onKeyDown={(event) => {
          if (event.altKey || event.ctrlKey || event.metaKey) return;
          const offset =
            event.key === 'ArrowUp' || event.key === 'ArrowLeft'
              ? -1
              : event.key === 'ArrowDown' || event.key === 'ArrowRight'
                ? 1
                : 0;
          if (offset || event.key === 'Home' || event.key === 'End') {
            event.preventDefault();
            event.stopPropagation();
            move(event.key === 'Home' ? 0 : event.key === 'End' ? ids.length - 1 : index + offset);
          } else if (event.key === 'Escape' && open) {
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
          }
        }}
        onPointerDown={(event) => {
          if (disabled || event.button !== 0) return;
          cleanup.current?.();
          const pointerId = event.pointerId,
            startX = event.clientX,
            startY = event.clientY;
          let active = false,
            destination: HTMLElement | null = null;
          const clearTarget = () => {
            destination?.classList.remove('order-drop-target');
            destination = null;
          };
          const finish = () => {
            clearTarget();
            if (root.current) setDragging(false);
            window.removeEventListener('pointermove', track);
            window.removeEventListener('pointerup', drop);
            window.removeEventListener('pointercancel', cancel);
            window.removeEventListener('blur', cancel);
            window.removeEventListener('keydown', key, true);
            cleanup.current = null;
          };
          const track = (moveEvent: PointerEvent) => {
            if (moveEvent.pointerId !== pointerId) return;
            if (!active && Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < 8)
              return;
            if (!active) {
              active = true;
              suppressClick.current = true;
              setOpen(false);
              setDragging(true);
            }
            moveEvent.preventDefault();
            const candidate = document
              .elementFromPoint(moveEvent.clientX, moveEvent.clientY)
              ?.closest<HTMLElement>('[data-order-item]');
            clearTarget();
            if (candidate?.dataset.orderGroup === group && candidate.dataset.orderItem !== id) {
              destination = candidate;
              candidate.classList.add('order-drop-target');
            }
            const list = root.current?.closest('.organize-variable-list');
            if (list) {
              const bounds = list.getBoundingClientRect();
              if (moveEvent.clientY < bounds.top + 35) list.scrollBy(0, -18);
              if (moveEvent.clientY > bounds.bottom - 35) list.scrollBy(0, 18);
            }
          };
          const drop = (upEvent: PointerEvent) => {
            if (upEvent.pointerId !== pointerId) return;
            const target = destination?.dataset.orderItem;
            finish();
            if (active && target) onMove(id, ids.indexOf(target));
            if (active) upEvent.preventDefault();
            setTimeout(() => {
              suppressClick.current = false;
            }, 0);
          };
          const cancel = () => {
            finish();
            suppressClick.current = false;
          };
          const key = (keyEvent: KeyboardEvent) => {
            if (active && keyEvent.key === 'Escape') {
              keyEvent.preventDefault();
              keyEvent.stopPropagation();
              cancel();
            }
          };
          cleanup.current = finish;
          window.addEventListener('pointermove', track, { passive: false });
          window.addEventListener('pointerup', drop);
          window.addEventListener('pointercancel', cancel);
          window.addEventListener('blur', cancel);
          window.addEventListener('keydown', key, true);
        }}
      >
        <GripVertical size={17} />
      </Button>
      {open && (
        <div
          id={menuId}
          className="order-move-menu"
          role="group"
          aria-label={'Move ' + name}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              setOpen(false);
              root.current?.querySelector<HTMLButtonElement>('[data-order-handle]')?.focus();
            }
          }}
        >
          <span className="order-move-menu-label">Move {name}</span>
          <Button
            type="button"
            variant="ghost"
            disabled={index <= 0}
            onClick={() => move(index - 1)}
          >
            <ArrowUp size={15} />
            Move earlier
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={index >= ids.length - 1}
            onClick={() => move(index + 1)}
          >
            <ArrowDown size={15} />
            Move later
          </Button>
          <Button type="button" variant="ghost" disabled={index <= 0} onClick={() => move(0)}>
            <ChevronsUp size={15} />
            Move to start
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={index >= ids.length - 1}
            onClick={() => move(ids.length - 1)}
          >
            <ChevronsDown size={15} />
            Move to end
          </Button>
        </div>
      )}
    </div>
  );
}
