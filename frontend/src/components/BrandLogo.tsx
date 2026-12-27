import Image from "next/image";

export function BrandLogo({ size = 32, className = "" }: { size?: number; className?: string }) {
  return (
    <span className="inline-flex shrink-0 items-center justify-center rounded-lg bg-[#FAF7F0] p-0.5 ring-1 ring-line/80 shadow-[1px_2px_6px_rgba(43,43,43,0.08)]">
      <Image
        src="/logo.svg"
        alt="SylloKite"
        width={size}
        height={size}
        priority
        className={`shrink-0 object-contain ${className}`}
      />
    </span>
  );
}
