"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { IBell, IFlame, IHome, IMic, IMoney } from "./Icons";
import { buzz } from "@/lib/feel";

const items = [
  { href: "/", label: "Home", icon: IHome },
  { href: "/money", label: "Money", icon: IMoney },
  { href: "/talk", label: "Talk to Mokh", icon: IMic, talk: true },
  { href: "/habits", label: "Habits", icon: IFlame },
  { href: "/reminders", label: "Reminders", icon: IBell },
];

export function Nav() {
  const real = usePathname();
  // Light up the tapped tab right away instead of after the new screen arrives.
  const [tapped, setTapped] = useState<string | null>(null);
  useEffect(() => setTapped(null), [real]);
  const path = tapped ?? real;
  if (path.startsWith("/talk")) return null;
  return (
    <nav className="nav" aria-label="Main">
      {items.map(({ href, label, icon: I, talk }) => {
        const on = href === "/" ? path === "/" : path.startsWith(href);
        return (
          <Link key={href} href={href} aria-label={label} aria-current={on ? "page" : undefined} className={talk ? "talk" : undefined} onClick={() => { setTapped(href); buzz("tap"); }}>
            <I />
          </Link>
        );
      })}
    </nav>
  );
}
