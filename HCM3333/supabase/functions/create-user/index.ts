// Edge Function: create-user  (deploy: supabase functions deploy create-user)
// Creates an auth user + profile (+ employee row) with the service key, so the
// browser never creates accounts and admins/HR are never logged out.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

const tempPassword = () => {
  const sets = ["ABCDEFGHJKMNPQRSTUVWXYZ", "abcdefghijkmnpqrstuvwxyz", "23456789", "@#$%&*"];
  const all = sets.join("");
  const rnd = (n: number) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
  const chars = sets.map((s) => s[rnd(s.length)]);
  while (chars.length < 12) chars.push(all[rnd(all.length)]);
  return chars.sort(() => rnd(3) - 1).join("");
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  let createdId: string | null = null;
  const url = Deno.env.get("SUPABASE_URL")!;
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  try {
    const caller = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: { user } } = await caller.auth.getUser();
    if (!user) return json({ error: "Not signed in" }, 401);

    const { data: me } = await admin.from("profiles").select("name,role,active").eq("id", user.id).single();
    if (!me || !me.active || !["admin", "hr"].includes(me.role)) return json({ error: "Not allowed" }, 403);

    const { email, name, role, employee } = await req.json();
    const cleanEmail = String(email ?? "").trim().toLowerCase();
    const cleanName = String(name ?? "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) return json({ error: "Invalid email address" }, 400);
    if (cleanName.length < 3) return json({ error: "Name must be at least 3 characters" }, 400);
    if (!["employee", "hr", "admin"].includes(role)) return json({ error: "Invalid role" }, 400);
    if (me.role === "hr" && role !== "employee") return json({ error: "HR can only create employees" }, 403);

    const ALLOWED = ["code", "phone", "address", "department_id", "designation_id", "join_date", "basic",
      "gender", "dob", "cnic", "emergency_name", "emergency_phone", "employment_type"];
    const clean = Object.fromEntries(Object.entries(employee ?? {}).filter(([k]) => ALLOWED.includes(k)));

    if (role === "employee") {
      if (!employee?.code) return json({ error: "Employee code is required" }, 400);
      const { data: dup } = await admin.from("employees").select("id").or(`code.eq.${employee.code},email.eq.${cleanEmail}`).limit(1);
      if (dup && dup.length) return json({ error: "Employee code or email already exists" }, 409);
      if (clean.cnic) {
        const { data: c } = await admin.from("employees").select("id").eq("cnic", clean.cnic).limit(1);
        if (c && c.length) return json({ error: "This CNIC is already registered" }, 409);
      }
    }

    const password = tempPassword();
    const { data: created, error: cErr } = await admin.auth.admin.createUser({
      email: cleanEmail, password, email_confirm: true,
    });
    if (cErr || !created.user) return json({ error: cErr?.message ?? "Could not create login" }, 400);
    createdId = created.user.id;

    const { error: pErr } = await admin.from("profiles").insert({
      id: createdId, name: cleanName, email: cleanEmail, role, must_change: true, active: true,
    });
    if (pErr) throw pErr;

    if (role === "employee") {
      const { error: eErr } = await admin.from("employees").insert({
        user_id: createdId, name: cleanName, email: cleanEmail, status: "active", ...clean,
      });
      if (eErr) throw eErr;
    }

    await admin.from("audit_log").insert({
      actor_id: user.id, actor_name: me.name, action: `CREATE_${role.toUpperCase()}`,
      entity: `profiles: ${cleanEmail}`, after_data: { email: cleanEmail, role },
    });
    return json({ user_id: createdId, temp_password: password });
  } catch (e) {
    if (createdId) {   // rollback so no half-created accounts remain
      await admin.from("employees").delete().eq("user_id", createdId);
      await admin.from("profiles").delete().eq("id", createdId);
      await admin.auth.admin.deleteUser(createdId);
    }
    return json({ error: (e as Error).message ?? "Unexpected error" }, 400);
  }
});
