import { requireUser } from "@/lib/auth";
import { PlaceProvider } from "@/components/PlaceProvider";
import { Nav } from "@/components/Nav";
import { OutboxRunner } from "@/components/OutboxRunner";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const u = await requireUser();
  return (
    <PlaceProvider place={u.place} who={u.id}>
      {children}
      <OutboxRunner />
      <Nav />
    </PlaceProvider>
  );
}
