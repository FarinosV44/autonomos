"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSessionClient } from "@/lib/supabase/server";
import { sessionMfaState } from "@/lib/supabase/mfa-session";
import { acceptNotice } from "@/server/assistant/store";

/** Borra una conversación propia y sus mensajes (en cascada). RLS solo deja borrar las del titular; el filtro se repite aquí. */
export async function deleteConversation(form: FormData): Promise<void> {
  const supabase = await createSessionClient();
  if (!supabase) return;
  const state = await sessionMfaState(supabase);
  const id = z.uuid().safeParse(form.get("id"));
  if (!state || state.blocked || !id.success) return;
  await supabase.from("assistant_conversations").delete().eq("id", id.data).eq("owner_id", state.user.id);
  revalidatePath("/app/asistente/");
}

/** Reconocimiento del aviso de privacidad del asistente, guardado en servidor (lo exige /api/asistente). */
export async function acknowledgeAssistantNotice(): Promise<boolean> {
  const supabase = await createSessionClient();
  if (!supabase) return false;
  const state = await sessionMfaState(supabase);
  if (!state || state.blocked) return false;
  return acceptNotice(supabase);
}
