/**
 * Подсказки на телефоне (автор 30.11): зажать объект — то же, что навести мышь на компьютере.
 * Срабатывают обработчики наведения (лупа карт, увеличение локации, превью компромата), а текст
 * подсказки `title` показывается пузырём у пальца. Следующее касание убирает подсказку.
 */
import styles from './longPress.module.css';

/** Сколько держать палец, мс. */
const HOLD_MS = 450;
/** Палец сдвинулся дальше — это перетаскивание или прокрутка, не зажатие. */
const SLOP_PX = 10;

/** Текст подсказки: ближайший предок с `title` (HTML) или `<title>` (SVG). */
export function hintText(el: Element | null): string | null {
  for (let e = el; e; e = e.parentElement) {
    const t = e.getAttribute('title') ?? e.querySelector(':scope > title')?.textContent;
    if (t) return t;
  }
  return null;
}

export function installLongPress(): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let start = { x: 0, y: 0 };
  let fired = false;
  let hovered: Element | null = null;
  let bubble: HTMLDivElement | null = null;

  const cancel = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const hide = () => {
    bubble?.remove();
    bubble = null;
    hovered?.dispatchEvent(
      new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }),
    );
    hovered = null;
  };
  const show = (el: Element, x: number, y: number) => {
    hovered = el;
    el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, clientX: x, clientY: y }));
    const text = hintText(el);
    if (!text) return;
    bubble = document.createElement('div');
    bubble.className = styles.bubble ?? '';
    bubble.textContent = text;
    document.body.append(bubble);
    // Над пальцем, не выходя за экран.
    const r = bubble.getBoundingClientRect();
    const left = Math.min(Math.max(8, x - r.width / 2), window.innerWidth - r.width - 8);
    const top = y - r.height - 24 >= 8 ? y - r.height - 24 : y + 24;
    bubble.style.left = `${left}px`;
    bubble.style.top = `${Math.min(top, window.innerHeight - r.height - 8)}px`;
  };

  document.addEventListener(
    'pointerdown',
    (e) => {
      // Любое новое нажатие: прошлое зажатие уже не глушит клик.
      fired = false;
      if (e.pointerType !== 'touch') return;
      hide();
      cancel();
      start = { x: e.clientX, y: e.clientY };
      const target = e.target instanceof Element ? e.target : null;
      timer = setTimeout(() => {
        timer = undefined;
        if (!target) return;
        fired = true;
        show(target, start.x, start.y);
      }, HOLD_MS);
    },
    { passive: true },
  );
  document.addEventListener(
    'pointermove',
    (e) => {
      if (timer && Math.hypot(e.clientX - start.x, e.clientY - start.y) > SLOP_PX) cancel();
    },
    { passive: true },
  );
  document.addEventListener('pointerup', cancel, { passive: true });
  document.addEventListener('pointercancel', cancel, { passive: true });
  // Отпустили после зажатия — это не тап: не выставлять рабочего, не брать карту.
  document.addEventListener(
    'click',
    (e) => {
      if (!fired) return;
      fired = false;
      e.stopPropagation();
      e.preventDefault();
    },
    true,
  );
  // Без системного меню «скопировать/сохранить картинку» при зажатии.
  document.addEventListener('contextmenu', (e) => {
    if (fired || timer) e.preventDefault();
  });
}
