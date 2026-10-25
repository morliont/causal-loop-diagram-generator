import { connection } from "next/server";
import { Workspace } from "@/components/Workspace";
import { publicOrigin } from "@/shared/server";

/** Spec §6.1: opens a shared diagram by its link. */
export default async function SharedDiagram({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await connection();
  return <Workspace sharedId={id} shareOrigin={publicOrigin()} />;
}
