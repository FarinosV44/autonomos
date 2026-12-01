import { z } from "zod";
import { AssistantChat } from "@/components/app/AssistantChat";
import { UpgradeNotice } from "@/components/app/UpgradeNotice";
import { createServiceClient } from "@/lib/supabase/server";
import { assistantConfigured } from "@/server/assistant/config";
import { getConversation, listConversations, loadConsents, loadMessages } from "@/server/assistant/store";
import { FEATURE_NAME, featureAccess } from "@/server/billing/features";
import { requireSessionUser } from "@/server/session";
import { deleteConversation } from "./actions";

export const metadata = { title: "Asistente fiscal" };

export default async function Page({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const { supabase, user } = await requireSessionUser("/app/asistente/");
  const access = await featureAccess(supabase, user.id, "asistente");
  const heading = (
    <>
      <h1 className="text-3xl font-[750]">Asistente fiscal</h1>
      <p className="mt-1 max-w-2xl text-tinta-2">
        Pregunta tus dudas de impuestos y cuota de autónomos. Las cifras las calcula nuestro motor fiscal y cada respuesta enlaza sus fuentes. Es información general, no asesoramiento vinculante.
      </p>
    </>
  );
  if (!access.allowed) return (<div>{heading}<div className="mt-6 max-w-2xl"><UpgradeNotice name={FEATURE_NAME.asistente} plan={access.requiredPlan} /></div></div>);

  const { c } = await searchParams;
  const selected = z.uuid().safeParse(c);
  const conversation = selected.success ? await getConversation(supabase, user.id, selected.data) : null;
  const [conversations, messages, consents] = await Promise.all([
    listConversations(supabase, user.id),
    conversation ? loadMessages(supabase, conversation.id) : Promise.resolve([]),
    loadConsents(supabase, user.id),
  ]);
  const available = assistantConfigured() && createServiceClient() !== null;

  return (
    <div>
      {heading}
      <div className="mt-6 grid gap-6 lg:grid-cols-[16rem_1fr]">
        <aside aria-labelledby="conv-h" className="order-2 lg:order-1">
          <div className="flex items-center justify-between">
            <h2 id="conv-h" className="font-semibold">Tus conversaciones</h2>
            <a href="/app/asistente/" className="text-sm text-cuadra underline">Nueva</a>
          </div>
          {conversations.length === 0 ? (
            <p className="mt-2 text-sm text-tinta-3">Aún no hay ninguna.</p>
          ) : (
            <ul className="mt-2 divide-y divide-linea-suave rounded-lg border border-linea bg-blanco">
              {conversations.map((cv) => (
                <li key={cv.id} className="flex items-start gap-2 p-2">
                  <a href={`/app/asistente/?c=${cv.id}`} aria-current={cv.id === conversation?.id ? "page" : undefined} className="min-w-0 flex-1 truncate rounded px-1 py-1 text-sm hover:bg-linea-suave aria-[current=page]:font-semibold">
                    {cv.title}
                  </a>
                  <form action={deleteConversation}>
                    <input type="hidden" name="id" value={cv.id} />
                    <button type="submit" className="rounded px-2 py-1 text-sm text-tinta-2 hover:bg-linea-suave" aria-label={`Borrar la conversación «${cv.title}»`}>
                      Borrar
                    </button>
                  </form>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs text-tinta-3">Al borrar una conversación se eliminan todos sus mensajes de tu cuenta.</p>
        </aside>
        <div className="order-1 lg:order-2">
          <AssistantChat key={conversation?.id ?? "nueva"} available={available} noticeAccepted={consents.notice} conversationId={conversation?.id ?? null} initialMessages={messages} />
        </div>
      </div>
    </div>
  );
}
