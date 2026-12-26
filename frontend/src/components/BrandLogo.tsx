import Image from "next/image";

export function BrandLogo({ size = 32 }: { size?: number }) {
  return (
    <Image
      src="/logo.png"
      alt="SylloKite logo"
      width={size}
      height={size}
      aria-hidden="true"
      className="shrink-0 rounded-lg object-contain ring-1 ring-line"
    />
  );
}
