const HANDLE = 56;
const MENU = { width: 268, height: 338 };
const clamp = (value, min, max) => Math.max(min, Math.min(value, Math.max(min, max)));

function launcherBounds(anchor, area, open) {
  const point = {
    x: clamp(anchor.x, area.x, area.x + area.width - HANDLE),
    y: clamp(anchor.y, area.y, area.y + area.height - HANDLE),
  };
  const direction = {
    horizontal: point.x - (MENU.width - HANDLE) >= area.x ? 'left' : 'right',
    vertical: point.y - (MENU.height - HANDLE) >= area.y ? 'up' : 'down',
  };
  const width = open ? MENU.width : HANDLE,
    height = open ? MENU.height : HANDLE;
  return {
    anchor: point,
    direction,
    bounds: {
      x: Math.round(direction.horizontal === 'left' ? point.x + HANDLE - width : point.x),
      y: Math.round(direction.vertical === 'up' ? point.y + HANDLE - height : point.y),
      width,
      height,
    },
  };
}

function panelBounds(anchor, area, expanded) {
  const width = Math.min(expanded ? 1120 : 500, area.width - 24);
  const height = Math.min(expanded ? 780 : 700, area.height - 24);
  const right = anchor.x + HANDLE + 10;
  const x = right + width <= area.x + area.width ? right : anchor.x - width - 10;
  return {
    x: Math.round(clamp(x, area.x + 12, area.x + area.width - width - 12)),
    y: Math.round(clamp(anchor.y, area.y + 12, area.y + area.height - height - 12)),
    width,
    height,
  };
}
module.exports = { HANDLE, launcherBounds, panelBounds };
