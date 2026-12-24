import Link from "next/link";

/** Example lines for an empty screen. Tapping one puts it in the box on Home, ready to send. */
export function Try({ lines }: { lines: string[] }) {
  return (
    <div className="try">
      {lines.map((l) => <Link key={l} href={`/?say=${encodeURIComponent(l)}`}>{l}</Link>)}
    </div>
  );
}
