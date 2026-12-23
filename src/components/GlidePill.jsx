// The highlight behind the picked item (side menu, High / Low / Auto, tabs…):
// one pill that glides from the old item to the new one. Put it first inside
// the box; `sel` finds the picked item. Moves with `transform`; the first
// placement doesn't animate. Styles: motion-pro.css.
import { useLayoutEffect, useRef } from 'react';

function place(pill, sel) {
  const on = pill?.parentElement?.querySelector(sel);
  if (!on?.offsetWidth) {
    pill?.classList.remove('glide-pill--on', 'glide-pill--ready');
    return;
  }
  pill.style.width = on.offsetWidth + 'px';
  pill.style.height = on.offsetHeight + 'px';
  pill.style.transform = `translate(${on.offsetLeft}px, ${on.offsetTop}px)`;
  if (pill.classList.contains('glide-pill--on')) pill.classList.add('glide-pill--ready');
  else {
    void pill.offsetWidth; // settle in place first, glide from the next change on
    pill.classList.add('glide-pill--on');
  }
}

export default function GlidePill({ sel = '.on' }) {
  const ref = useRef(null);
  // Drawn again with its box, so it always knows about a new pick.
  useLayoutEffect(() => place(ref.current, sel));
  // Text size, page zoom, window size, fonts arriving, a hidden section shown again.
  useLayoutEffect(() => {
    const ro = new ResizeObserver(() => place(ref.current, sel));
    ro.observe(ref.current.parentElement);
    return () => ro.disconnect();
  }, [sel]);
  return <span ref={ref} className="glide-pill" aria-hidden="true" />;
}
