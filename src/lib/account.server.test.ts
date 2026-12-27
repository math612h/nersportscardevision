import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { deleteAccountCore } from "./account.server";
function setup() {
 const rpc = vi.fn().mockResolvedValue({ data: [], error: null });
 const remove = vi.fn().mockResolvedValue({ error: null });
 const deleteUser = vi.fn().mockResolvedValue({ error: null });
 const from = vi.fn(() => ({ remove }));
 const client = { rpc, storage: { from }, auth: { admin: { deleteUser } } } as unknown as SupabaseClient;
 return { rpc, remove, deleteUser, from, client };
}
describe("beskyttet kontosletning", () => {
 it("fjerner kun returnerede ejede filer før den aktuelle konto", async () => {
  const m = setup();
  m.rpc.mockResolvedValueOnce({ data: [{ bucket_id: "stream-photos", name: "driver/photo.jpg" }, { bucket_id: "team-logos", name: "team/logo.jpg" }], error: null });
  expect(await deleteAccountCore("driver", m.client)).toEqual({ ok: true });
  expect(m.rpc).toHaveBeenCalledWith("account_owned_storage_objects", { _user_id: "driver" });
  expect(m.from.mock.calls).toEqual([["stream-photos"], ["team-logos"]]);
  expect(m.remove.mock.calls).toEqual([[["driver/photo.jpg"]], [["team/logo.jpg"]]]);
  expect(m.deleteUser).toHaveBeenCalledExactlyOnceWith("driver");
  expect(m.remove.mock.invocationCallOrder.every(n => n < (m.deleteUser.mock.invocationCallOrder[0] ?? 0))).toBe(true);
 });
 it("stopper uden kontosletning ved fejl i filliste eller filfjernelse", async () => {
  const m = setup(); m.rpc.mockResolvedValueOnce({ data: null, error: { message: "denied" } });
  await expect(deleteAccountCore("driver", m.client)).rejects.toThrow("Kontoen er ikke slettet");
  expect(m.deleteUser).not.toHaveBeenCalled();
  m.rpc.mockResolvedValueOnce({ data: [{ bucket_id: "stream-photos", name: "driver/photo" }], error: null });
  m.remove.mockResolvedValueOnce({ error: { message: "failed" } });
  await expect(deleteAccountCore("driver", m.client)).rejects.toThrow("Prøv kontosletningen igen");
  expect(m.deleteUser).not.toHaveBeenCalled();
 });
 it("genforsøg uden filer er sikkert og skjuler ikke fejl fra kontosletning", async () => {
  const m = setup(); m.deleteUser.mockResolvedValueOnce({ error: { message: "Delete failed" } });
  await expect(deleteAccountCore("driver", m.client)).rejects.toThrow("Delete failed");
  expect(await deleteAccountCore("driver", m.client)).toEqual({ ok: true });
  expect(m.remove).not.toHaveBeenCalled();
 });
});
