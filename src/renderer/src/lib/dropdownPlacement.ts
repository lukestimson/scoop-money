export function shouldDropUp(
  anchor: Pick<DOMRect, "top" | "bottom">,
  viewportHeight: number,
  menuHeight: number,
  gap = 4,
): boolean {
  const spaceBelow = viewportHeight - anchor.bottom - gap;
  const spaceAbove = anchor.top - gap;

  return spaceBelow < menuHeight && spaceAbove > spaceBelow;
}
