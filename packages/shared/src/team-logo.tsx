import { cn } from "./utils";

/** A team logo at a fixed square size; an empty box of the same size when there is none. */
export function TeamLogo({
  src,
  size = 16,
  className,
}: {
  src: string | null | undefined;
  size?: number;
  className?: string;
}) {
  if (!src)
    return (
      <span
        className={cn("inline-block shrink-0", className)}
        style={{ width: size, height: size }}
      />
    );
  return (
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      className={cn("inline-block shrink-0 object-contain", className)}
    />
  );
}
