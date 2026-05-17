import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function LegacyTaskBatchPage({
  params,
}: {
  params: Promise<{ id: string; batchId: string }>;
}) {
  const { id, batchId } = await params;
  redirect(`/projects/${id}/goals/${batchId}`);
}
