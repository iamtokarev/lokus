/** @part-of ui.tasks */

/** A name with its initial in a circle beside it. */
export function Face({ name, size = 18 }: { name: string; size?: number }) {
  if (!name) return null;
  return (
    <span className="face">
      <span className="avatar" style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}>
        {name.trim().slice(0, 1).toUpperCase() || "?"}
      </span>
      {name}
    </span>
  );
}
