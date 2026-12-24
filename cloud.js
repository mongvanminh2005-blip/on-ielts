"use strict";
/* Nối app.js với Supabase. app.js gọi claude.use("db" | "user" | "sample"); ở đây ba phần đó được thay
   bằng bảng items trên Supabase, phiên đăng nhập, và hộp thoại sao chép sang Claude. */
(() => {
  const { url, key } = window.IELTS_CONFIG;
  const byId = (id) => document.getElementById(id);
  const DOMAIN = "@users.on-ielts.app";
  const client = url ? supabase.createClient(url, key, { auth: { storageKey: "ielts-dang-nhap", detectSessionInUrl: false } }) : null;

  // Link mời: #moi=<mã>. Giữ mã trong phiên này rồi bỏ khỏi thanh địa chỉ.
  let invite = "";
  const readInvite = () => {
    const found = location.hash.match(/^#moi=([A-Za-z0-9_-]{16,})$/);
    if (!found) return false;
    invite = found[1];
    history.replaceState(null, "", "#taikhoan");
    return true;
  };
  readInvite();
  window.addEventListener("hashchange", () => { if (readInvite()) { window.dispatchEvent(new HashChangeEvent("hashchange")); showAccount(); } });

  const sessionReady = client ? client.auth.getSession().then(({ data }) => data.session).catch(() => null) : Promise.resolve(null);
  const nameOf = (session) => session.user.email.replace(DOMAIN, "");
  const fail = (error) => {
    // Hết phiên thì không thử lại; còn lại (mạng, máy chủ bận) thì app.js tự thử lại sau.
    const denied = error && (["42501", "PGRST301", "PGRST303"].includes(error.code) || error.status === 401 || error.status === 403);
    throw Object.assign(new Error(error && error.message || "offline"), { code: denied ? "denied" : "unavailable" });
  };

  /* ---- Bài làm: mỗi mục một dòng, máy chủ giữ bản có mốc t mới hơn ---- */
  function collection() {
    const known = {}; // khóa -> t mà máy chủ đã có
    let since = null, notify = null, onError = null, loading = false, loaded = false;
    async function pull() {
      if (loading || !notify) return;
      loading = true;
      try {
        const { data, error } = await client.rpc("load_items", { since });
        if (error) fail(error);
        since = data.now;
        for (const [k, v] of Object.entries(data.items)) known[k] = v.t;
        if (!loaded || Object.keys(data.items).length) {
          loaded = true;
          notify({ docs: [{ data: () => ({ items: data.items }) }], metadata: { fromCache: false } });
        }
      } catch (error) {
        if (error.code === "denied") { notify = null; onError(error); }
        else if (!loaded) setTimeout(pull, 15000);
      } finally { loading = false; }
    }
    document.addEventListener("visibilitychange", () => { if (!document.hidden) pull(); });
    window.addEventListener("online", pull);
    setInterval(() => { if (!document.hidden) pull(); }, 60000);
    return {
      onSnapshot(next, error) { notify = next; onError = error; pull(); },
      doc: () => ({
        async set({ items }) {
          const fresh = Object.entries(items).filter(([k, v]) => !(known[k] >= v.t));
          for (let i = 0; i < fresh.length; i += 200) {
            const part = fresh.slice(i, i + 200);
            const { error } = await client.rpc("save_items", { items: Object.fromEntries(part) }).then((r) => r, (e) => ({ error: e }));
            if (error) fail(error);
            for (const [k, v] of part) known[k] = v.t;
          }
        },
      }),
    };
  }

  /* ---- Nhờ Claude chữa: sao chép yêu cầu, dán câu trả lời về ---- */
  let settle = null;
  function askClaude(prompt) {
    const box = byId("ask");
    byId("ask-answer").value = "";
    byId("ask-message").textContent = "";
    byId("ask-copy").textContent = "Sao chép yêu cầu";
    byId("ask-copy").onclick = async () => {
      try { await navigator.clipboard.writeText(prompt); byId("ask-copy").textContent = "Đã sao chép"; }
      catch (_) {
        const area = byId("ask-answer");
        area.value = prompt; area.focus(); area.select();
        byId("ask-message").textContent = "Trình duyệt không cho sao chép tự động. Hãy sao chép phần đang chọn, rồi dán câu trả lời đè lên.";
      }
    };
    byId("ask-save").onclick = () => {
      const text = byId("ask-answer").value.trim();
      if (!text || text === prompt.trim()) { byId("ask-message").textContent = "Dán câu trả lời của Claude vào ô trên trước."; return; }
      const done = settle; settle = null;
      box.close();
      done.resolve({ text });
    };
    return new Promise((resolve, reject) => { settle = { resolve, reject }; box.showModal(); });
  }

  /* ---- Trang tài khoản ---- */
  const message = (text) => { byId("account-message").textContent = text; };
  async function showAccount() {
    const session = await sessionReady;
    byId("account-link").textContent = session ? `Tài khoản: ${nameOf(session)}` : "Đăng nhập";
    byId("account-link").parentElement.hidden = !client;
    byId("account-in").hidden = !session;
    byId("account-form").hidden = !!session || !client;
    if (session) byId("account-name").textContent = nameOf(session);
    const note = byId("account-note");
    note.hidden = !!session || !client;
    if (!note.hidden) {
      const link = Object.assign(document.createElement("a"), { href: "#taikhoan", textContent: "Đăng nhập" });
      note.replaceChildren("Bài làm đang chỉ lưu trên máy này. ", link, " để mở được trên máy khác.");
    }
    byId("account-lead").textContent = invite ? "Chọn tên đăng nhập và mật khẩu để tạo tài khoản. Bài đã làm trên máy này được giữ lại." : "Đăng nhập để lưu bài và học tiếp trên máy khác.";
    byId("acc-go").textContent = invite ? "Tạo tài khoản" : "Đăng nhập";
    byId("acc-pass").autocomplete = invite ? "new-password" : "current-password";
  }
  const PROBLEMS = {
    invite: "Link mời đã được dùng hoặc không đúng. Nếu đã có tài khoản, mở lại trang rồi đăng nhập.",
    username: "Tên đăng nhập cần 3 đến 30 ký tự: chữ không dấu, số, dấu chấm, gạch dưới hoặc gạch ngang.",
    password: "Mật khẩu cần ít nhất 8 ký tự.",
    taken: "Tên này đã có người dùng. Chọn tên khác.",
  };
  async function submit(event) {
    event.preventDefault();
    const username = byId("acc-user").value.trim().toLowerCase(), password = byId("acc-pass").value, go = byId("acc-go");
    message("");
    if (!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(username)) return message(PROBLEMS.username);
    if (invite && password.length < 8) return message(PROBLEMS.password);
    go.disabled = true;
    try {
      if (invite) {
        const reply = await fetch(`${url}/functions/v1/tao-tai-khoan`, {
          method: "POST", headers: { "Content-Type": "application/json", apikey: key }, body: JSON.stringify({ code: invite, username, password }),
        });
        const result = await reply.json();
        if (!reply.ok) return message(PROBLEMS[result.error] || "Chưa tạo được tài khoản. Thử lại sau ít phút.");
        invite = "";
      }
      const { error } = await client.auth.signInWithPassword({ email: username + DOMAIN, password });
      if (error) { showAccount(); return message(error.status === 400 ? "Sai tên đăng nhập hoặc mật khẩu." : "Chưa đăng nhập được. Kiểm tra mạng rồi thử lại."); }
      location.hash = "#homnay";
      location.reload();
    } catch (_) { message("Không kết nối được. Kiểm tra mạng rồi thử lại."); }
    finally { go.disabled = false; }
  }
  async function logout() {
    byId("logout").disabled = true;
    // Gửi nốt bài chưa lưu; không gửi được thì hỏi lại thay vì xóa.
    let state = {};
    try { state = JSON.parse(localStorage.getItem("ielts-giao-trinh")) || {}; } catch (_) { /* không có gì để gửi */ }
    const { error } = await client.rpc("save_items", { items: state }).then((r) => r, (e) => ({ error: e }));
    if (error && !byId("logout").dataset.sure) {
      byId("logout").dataset.sure = "1"; byId("logout").disabled = false; byId("logout").textContent = "Vẫn đăng xuất";
      return message("Chưa gửi được các thay đổi mới nhất. Đăng xuất bây giờ có thể mất phần đó.");
    }
    await client.auth.signOut({ scope: "local" }).catch(() => {});
    localStorage.removeItem("ielts-giao-trinh");
    location.reload();
  }

  byId("account-form").addEventListener("submit", submit);
  byId("logout").addEventListener("click", logout);
  byId("ask-close").addEventListener("click", () => byId("ask").close());
  byId("ask").addEventListener("close", () => {
    const left = settle; settle = null;
    if (left) left.reject(Object.assign(new Error("cancelled"), { code: "cancelled" }));
  });
  showAccount();

  const store = client ? { collection } : null;
  const user = { id: async () => { const s = await sessionReady; return s && s.user.id; } };
  window.claude = { use: async (name) => (name === "db" ? store : name === "user" ? user : name === "sample" ? askClaude : null) };
})();
