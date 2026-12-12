import { z } from "zod";
import { adminContext, apiError, demoMutation } from "@/server/admin-mutations";
import { kstDateKey } from "@/lib/time";

const input = z.object({
  challengeId: z.coerce.number().int().positive(),
  amount: z.number().int().nonnegative(),
  paidAmount: z.number().int().positive(),
  date: z.iso.date(),
});

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await adminContext();
    const id = Number((await context.params).id);
    const parsed = input.safeParse(await request.json());
    if (!Number.isSafeInteger(id) || id < 1 || !parsed.success) throw new Error("참가자와 반환 내역을 확인해 주세요.");
    const { challengeId, amount, paidAmount, date } = parsed.data;
    if (amount > paidAmount || date > kstDateKey()) throw new Error("반환 금액과 날짜를 확인해 주세요.");
    if (ctx.demo) return demoMutation();
    // Conditional update prevents two operators from recording the same return.
    const { data, error } = await ctx.db.from("participants")
      .update({ refunded_amount: amount, refunded_on: date, refunded_by: ctx.operatorId })
      .eq("id", id).eq("challenge_id", challengeId).eq("paid_amount", paidAmount)
      .is("refunded_amount", null).select("id");
    if (error) throw new Error("반환일이 납부일 이후인지 확인하고 다시 시도해 주세요.");
    if (data?.length !== 1) return Response.json({ error: "이미 기록했거나 납부 내역이 바뀌었습니다. 새로고침해 주세요." }, { status: 409 });
    return Response.json({ ok: true });
  } catch (error) {
    return apiError(error);
  }
}
