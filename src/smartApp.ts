import { AI, registerMetricsProvider } from "./ai";
import { Analytics, type StudentMetrics } from "./analytics";
import { DIAGNOSTIC_TEST, ERROR_CATS, LEVELS, objByCode, OBJECTIVES, taskById, TASKS } from "./data";
import { Runner, type RunnerState } from "./runner";
import { decodeShare, downloadFile, encodeShare, registerToastHandler, Store } from "./store";
import type { CheckResult, ErrorCategory, Session, StudentRecord, Task } from "./types";

const esc = AI.esc;
const $ = <T extends Element = HTMLElement>(s: string, r: ParentNode = document) => r.querySelector(s) as T | null;
const $$ = <T extends Element = HTMLElement>(s: string, r: ParentNode = document) => [...r.querySelectorAll(s)] as T[];
const pct = (v: number | null | undefined) => (v == null ? "—" : v + "%");
const fmtDate = (ts?: number | null) =>
  ts ? new Date(ts).toLocaleString("kk-KZ", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—";
const ago = (ts?: number | null) => {
  if (!ts) return "—";
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return "қазір";
  if (m < 60) return m + " мин бұрын";
  const h = Math.round(m / 60);
  if (h < 24) return h + " сағ бұрын";
  return Math.round(h / 24) + " күн бұрын";
};

function toast(msg: string, type = "") {
  $$(".toast").forEach(t => t.remove());
  const t = document.createElement("div");
  t.className = "toast " + type;
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3200);
}

registerToastHandler(toast);
registerMetricsProvider(Analytics.metrics);

interface TrainerState {
  taskId: string | null;
  fails: number;
  start: number;
  hintStep: number;
  lastResult: CheckResult | null;
  nudged: boolean;
  busy: boolean;
  feedback: string;
  reset?: boolean;
  downgraded?: boolean;
}

interface ChatMsg {
  me: boolean;
  html: string;
}

const S: {
  sess: Session | null;
  route: string;
  params: string[];
  tr: TrainerState;
  chat: ChatMsg[];
  tchat: ChatMsg[];
  diagAnswers: Record<string, number>;
  diagRetake: boolean;
  sort: { key: string; dir: number };
  filter: string;
} = {
  sess: null,
  route: "",
  params: [],
  tr: { taskId: null, fails: 0, start: 0, hintStep: 0, lastResult: null, nudged: false, busy: false, feedback: "" },
  chat: [],
  tchat: [],
  diagAnswers: {},
  diagRetake: false,
  sort: { key: "score", dir: -1 },
  filter: "",
};

let nudgeTimer: ReturnType<typeof setInterval> | null = null;
let pyStatUnsub: (() => void) | null = null;

function getMountEl(): HTMLElement {
  return document.getElementById("smart-root") || document.getElementById("root") || document.body;
}

function go(r: string) {
  if (location.hash !== "#/" + r) location.hash = "#/" + r;
  else render();
}

function render() {
  S.sess = Store.session();
  const h = location.hash.replace(/^#\/?/, "");
  const [route, ...params] = h.split("/").map(p => {
    try {
      return decodeURIComponent(p);
    } catch {
      return p;
    }
  });
  S.route = route || "";
  S.params = params;
  if (nudgeTimer) {
    clearInterval(nudgeTimer);
    nudgeTimer = null;
  }
  if (pyStatUnsub) {
    pyStatUnsub();
    pyStatUnsub = null;
  }
  if (!S.sess) {
    renderLanding();
    return;
  }
  if (S.sess.role === "student") {
    if (!S.sess.code || !Store.student(S.sess.code)) {
      Store.setSession(null);
      renderLanding();
      return;
    }
    if (!["home", "diag", "trainer", "ai", "goals", "share"].includes(S.route)) S.route = "home";
  } else {
    if (!["overview", "students", "student", "help", "tasks", "ai", "data", "goals"].includes(S.route)) S.route = "overview";
  }
  renderApp();
}

function modal(html: string, cls = "") {
  const m = document.createElement("div");
  m.className = "modal-bg";
  m.innerHTML = `<div class="modal ${cls}"><div class="row" style="justify-content:flex-end"><button class="btn sm" data-close>✕</button></div>${html}</div>`;
  m.onclick = e => {
    const target = e.target as HTMLElement;
    if (target === m || target.closest("[data-close]")) m.remove();
  };
  document.body.appendChild(m);
  return m;
}

function confirmModal(message: string, onConfirm: () => void, danger = false) {
  const m = modal(
    `<p style="font-size:15px;margin:8px 0 18px">${esc(message)}</p>
     <div class="row" style="justify-content:flex-end">
       <button class="btn sm" data-close>Бас тарту</button>
       <button class="btn sm ${danger ? "danger-fill" : "pri"}" id="confirmYes">Иә, растау</button>
     </div>`,
    "sm"
  );
  m.querySelector("#confirmYes")?.addEventListener("click", () => {
    m.remove();
    onConfirm();
  });
}

/* ═══════════ Кіру беті ═══════════ */
function renderLanding() {
  const hasTeacher = !!Store.db.teacher;
  getMountEl().innerHTML = `
  <div class="landing">
    <header class="hero"><div class="wrap">
      <div class="brand"><div class="logo">🎯</div>Smart-бақылау</div>
      <h1>Үлгерімі төмен оқушыларға арналған ЖИ негізіндегі жеке оқу траекториясы</h1>
      <p>8-сынып информатика · Python: if-elif-else, while, for/range, break/continue. Оқушы өз деңгейінде (A → B → C) жаттығады, ЖИ-көмекші қатені қазақша түсіндіреді, ал мұғалім әр оқушының нәтижесін талдап, көмекке мұқтаж оқушыларды бірден көреді.</p>
      <div class="row" style="margin-top:14px"><span class="pill">ҚР МЖМБС 8.3.1.1 – 8.3.3.2</span><span class="pill">Нағыз Python 3 браузерде</span><span class="pill">Интернетсіз ЖИ-талдаушы</span></div>
    </div></header>
    <div class="login-grid">
      <div class="login-card">
        <h2>👩‍🎓 Оқушы кабинеті</h2>
        <p class="muted small">Аты-жөніңізді емес, мұғалім берген кодты енгізіңіз (мысалы: 8A-05). Деректер жасырын сақталады.</p>
        <form id="stuForm">
          <div class="field"><label>Оқушы коды</label><input class="input" name="code" placeholder="8A-05" maxlength="12" autocomplete="off" required></div>
          <div class="field"><label>Сынып</label><select class="input" name="cls"><option>8А</option><option>8Ә</option><option>8Б</option><option>8В</option><option>8Г</option><option>8Ғ</option></select></div>
          <div class="err-msg" id="stuErr"></div>
          <button class="btn pri lg" style="width:100%;justify-content:center">Кабинетке кіру →</button>
        </form>
      </div>
      <div class="login-card">
        <h2>👨‍🏫 Мұғалім панелі</h2>
        <p class="muted small">${hasTeacher ? "Логин мен құпия сөзді енгізіңіз." : "Алғашқы кіру: мұғалім аккаунтын осы құрылғыда тіркеңіз."}</p>
        <form id="tForm">
          ${hasTeacher ? "" : `<div class="field"><label>Аты-жөні</label><input class="input" name="name" placeholder="Информатика мұғалімі" required></div>`}
          <div class="field"><label>Логин</label><input class="input" name="login" placeholder="teacher8" required autocomplete="username"></div>
          <div class="field"><label>Құпия сөз</label><input class="input" type="password" name="pass" required autocomplete="current-password"></div>
          <div class="err-msg" id="tErr"></div>
          <button class="btn pri lg" style="width:100%;justify-content:center">${hasTeacher ? "Панельге кіру" : "Тіркелу және кіру"}</button>
        </form>
        <div class="row" style="margin-top:12px"><button type="button" class="btn sm ghost" data-act="demoTeacher">⚡ Демо-режим: мұғалім (үлгі деректермен)</button></div>
      </div>
    </div>
    <div class="features">
      <div class="feat"><div class="ic">🧭</div><b>Адаптивті A/B/C</b><span class="small muted">Диагностика деңгейді анықтайды, қате мен сәттілікке қарай деңгей өзгереді.</span></div>
      <div class="feat"><div class="ic">🤖</div><b>ЖИ-көмекші</b><span class="small muted">Қатені қазақша түсіндіреді, 3 сатылы кеңес береді, тақырыпты мысалмен ашады.</span></div>
      <div class="feat"><div class="ic">📊</div><b>Мұғалім аналитикасы</b><span class="small muted">Меңгеру деңгейі, қате түрлері, қауіп бағасы және динамика.</span></div>
      <div class="feat"><div class="ic">🛟</div><b>Көмек ұсыныстары</b><span class="small muted">Үлгерімі төмен оқушыларды автоматты табу және нақты іс-шаралар.</span></div>
    </div>
  </div>`;

  const stuForm = $<HTMLFormElement>("#stuForm");
  if (stuForm) {
    stuForm.onsubmit = e => {
      e.preventDefault();
      const f = new FormData(stuForm);
      const rawCode = String(f.get("code") || "");
      const code = Store.normCode(rawCode);
      const stuErr = $("#stuErr")!;
      if (code.length < 2 || !/^[0-9A-ZА-ЯӘІҢҒҮҰҚӨҺЁ\-_.]+$/i.test(code)) {
        stuErr.textContent = "Кодты дұрыс енгізіңіз: әріп, сан және сызықша (мысалы: 8A-05).";
        return;
      }
      if (/\s/.test(rawCode.trim()) || rawCode.trim().split(/\s+/).length > 1) {
        stuErr.textContent = "Аты-жөніңізді емес, кодты жазыңыз.";
        return;
      }
      Store.ensureStudent(code, String(f.get("cls") || ""));
      Store.setSession({ role: "student", code });
      go("home");
    };
  }

  const tForm = $<HTMLFormElement>("#tForm");
  if (tForm) {
    tForm.onsubmit = async e => {
      e.preventDefault();
      const f = new FormData(tForm);
      const login = String(f.get("login") || "").trim();
      const pass = String(f.get("pass") || "");
      const tErr = $("#tErr")!;
      if (!Store.db.teacher) {
        if (login.length < 3 || pass.length < 4) {
          tErr.textContent = "Логин кемінде 3, құпия сөз кемінде 4 таңба.";
          return;
        }
        await Store.registerTeacher(String(f.get("name") || "Мұғалім").trim(), login, pass);
        Store.setSession({ role: "teacher", name: Store.db.teacher!.name });
        toast("Мұғалім аккаунты тіркелді", "ok");
        go("overview");
        return;
      }
      if (await Store.checkTeacher(login, pass)) {
        Store.setSession({ role: "teacher", name: Store.db.teacher.name });
        go("overview");
      } else {
        tErr.textContent = "Логин немесе құпия сөз қате.";
      }
    };
  }
}

/* ═══════════ Қаңқа ═══════════ */
const NAV_S: [string, string, string][] = [
  ["home", "🏠", "Басты бет"],
  ["diag", "📝", "Диагностика"],
  ["trainer", "💻", "Python тренажері"],
  ["ai", "🤖", "ЖИ-көмекші"],
  ["goals", "🎯", "Оқу мақсаттары"],
  ["share", "📤", "Нәтижені жіберу"],
];
const NAV_T: [string, string, string][] = [
  ["overview", "📊", "Сынып аналитикасы"],
  ["students", "👥", "Оқушылар"],
  ["help", "🛟", "Көмек қажет оқушылар"],
  ["tasks", "📚", "Тапсырмалар банкі"],
  ["ai", "🤖", "ЖИ-талдаушы"],
  ["goals", "🎯", "Оқу мақсаттары"],
  ["data", "💾", "Деректер"],
];
const TITLES: Record<string, string> = {
  home: "Басты бет",
  diag: "Диагностикалық тест",
  trainer: "Python тренажері",
  ai: "ЖИ-көмекші",
  goals: "Оқу мақсаттары және траектория",
  share: "Нәтижені мұғалімге жіберу",
  overview: "Сынып аналитикасы",
  students: "Оқушылар",
  student: "Оқушы профилі",
  help: "Үлгерімі төмен оқушыларға көмек",
  tasks: "Тапсырмалар банкі",
  data: "Деректерді басқару",
};

function updatePyStat(s: RunnerState) {
  const el = $("#pystat");
  if (!el) return;
  el.className = "pystat " + s;
  const span = el.querySelector("span");
  if (span) {
    span.textContent =
      {
        idle: "Python: күту",
        loading: "Python жүктелуде…",
        ready: "Python 3 дайын",
        error: "Python жүктелмеді",
      }[s] || "Python";
  }
}

function renderApp() {
  const sess = S.sess!;
  const isT = sess.role === "teacher";
  const nav = isT ? NAV_T : NAV_S;
  let badge = 0;
  if (isT) badge = Store.students().filter(s => Analytics.risk(s).zone === "red").length;
  const st = isT ? null : Store.student(sess.code!);
  const pendingA = st ? st.assigned.filter(a => !a.done).length : 0;
  const active = S.route === "student" ? "students" : S.route;

  getMountEl().innerHTML = `
  <div class="app">
    <aside class="side" id="side">
      <div class="brand"><div class="logo">🎯</div>Smart-бақылау</div>
      <nav class="nav">${nav
        .map(
          ([r, i, t]) =>
            `<a href="#/${r}" class="${active === r ? "on" : ""}"><span class="ico">${i}</span>${t}${
              r === "help" && badge ? `<span class="badge">${badge}</span>` : ""
            }${r === "trainer" && pendingA ? `<span class="badge" style="background:var(--acc)">${pendingA}</span>` : ""}</a>`
        )
        .join("")}</nav>
      <div class="who">${
        isT
          ? `<b>${esc(sess.name || "Мұғалім")}</b>Мұғалім${sess.demo ? " · демо" : ""}`
          : `<b>Оқушы ${esc(st!.code)}</b><span id="sideWhoLevel">${esc(st!.cls || "")} · деңгей ${st!.level || "—"}</span>`
      }
        <div style="margin-top:10px"><button class="btn sm" data-act="logout" style="width:100%;justify-content:center;background:#1e293b;border-color:#334155;color:#e2e8f0">Шығу</button></div></div>
    </aside>
    <div class="main">
      <div class="topbar"><button class="btn sm menu-btn" data-act="menu">☰</button><h1>${TITLES[S.route] || ""}</h1><span class="spacer"></span><span class="pystat" id="pystat"><i></i><span>Python</span></span></div>
      <div class="content" id="view"></div>
    </div>
  </div>`;

  pyStatUnsub = Runner.onState(updatePyStat);
  const V = $("#view")!;
  const teacherViews: Record<string, (el: HTMLElement) => void> = {
    overview: vOverview,
    students: vStudents,
    student: vStudent,
    help: vHelp,
    tasks: vTasks,
    ai: vTeacherAI,
    data: vData,
    goals: vGoals,
  };
  const studentViews: Record<string, (el: HTMLElement) => void> = {
    home: vHome,
    diag: vDiag,
    trainer: vTrainer,
    ai: vStudentAI,
    goals: vGoals,
    share: vShare,
  };
  const viewFn = isT ? teacherViews[S.route] : studentViews[S.route];
  viewFn?.(V);
  window.scrollTo(0, 0);
}

function me(): StudentRecord {
  return Store.student(S.sess!.code!)!;
}

/* ═══════════ ОҚУШЫ: Басты бет ═══════════ */
function nextTask(st: StudentRecord): { task: Task; why: string } | null {
  const pend = st.assigned.find(a => !a.done && taskById[a.taskId]);
  if (pend) return { task: taskById[pend.taskId], why: "Мұғалім тағайындаған жеке тапсырма" };
  const solved = new Set(st.attempts.filter(a => a.ok).map(a => a.taskId));
  const lvl = st.level || "B";
  const M = Analytics.metrics(st);
  const objOrder = M.weakObj ? [M.weakObj, ...OBJECTIVES.map(o => o.code).filter(c => c !== M.weakObj)] : OBJECTIVES.map(o => o.code);
  for (const c of objOrder) {
    const t = TASKS.find(x => x.obj === c && x.level === lvl && !solved.has(x.id));
    if (t) return { task: t, why: `${lvl} деңгейі · ${M.weakObj === c ? "әлсіз тақырып" : "кезекті тақырып"}` };
  }
  const t = TASKS.find(x => !solved.has(x.id));
  return t ? { task: t, why: "Шешілмеген тапсырма" } : null;
}

function studentTips(st: StudentRecord, M: StudentMetrics): string {
  const tips: string[] = [];
  if (!st.diag) tips.push("Диагностикалық тестті тапсыр — жүйе саған лайықты тапсырмаларды таңдайды.");
  if (M.topError) tips.push(`<b>${ERROR_CATS[M.topError].label}</b> жиі кездеседі. ${AI.ERROR_ADVICE_STUDENT[M.topError]}`);
  if (M.weakObj) {
    tips.push(
      `«${esc(objByCode[M.weakObj].short)}» тақырыбын қайталап ал: ЖИ-көмекшіге «${esc(
        objByCode[M.weakObj].short.split(" ")[0]
      )}» деп жаз — мысалмен түсіндіреді.`
    );
  }
  if (M.streakFail >= 3) tips.push("Бірнеше рет қатарынан болмады — «Кеңес» батырмасын қолдан, ол 3 сатылы: бағыт → нұсқау → үлгі.");
  if (M.hintsPerTask >= 2) tips.push("Кеңес сұрамас бұрын кодты трассировка кестесімен қолмен орындап көр — дағды тезірек қалыптасады.");
  if (M.trend != null && M.trend > 0) tips.push(`Соңғы нәтижелерің ${M.trend}%-ға жақсарды — жалғастыр! 🎉`);
  if (!tips.length) tips.push("Жақсы бастама! Келесі деңгейдің тапсырмаларын орындап көр.");
  return "<ul class='small' style='padding-left:18px;margin:0;list-style:disc'>" + tips.map(t => `<li style="margin-bottom:6px">${t}</li>`).join("") + "</ul>";
}

function objBars(M: StudentMetrics): string {
  return OBJECTIVES.map(o => {
    const v = M.byObj[o.code].mastery;
    const col = v == null ? "#cbd5e1" : v < 40 ? "var(--red)" : v < 70 ? "var(--yel)" : "var(--grn)";
    return `<div class="hbar"><span title="${esc(o.title)}">${o.code} · ${esc(o.short)}</span><div class="bar"><i style="width:${
      v || 0
    }%;background:${col}"></i></div><b>${pct(v)}</b></div>`;
  }).join("");
}

function vHome(V: HTMLElement) {
  const st = me();
  const M = Analytics.metrics(st);
  const nt = nextTask(st);
  const lv = st.level;
  V.innerHTML = `
  ${
    !st.diag
      ? `<div class="banner info">📝 <div><b>Бастау үшін диагностикалық тест тапсырыңыз.</b> 12 сұрақ, ~10 минут. Нәтижесі бойынша сізге лайықты деңгей (A, B немесе C) таңдалады. <div style="margin-top:8px"><a class="btn sm pri" href="#/diag">Тестті бастау</a></div></div></div>`
      : ""
  }
  ${st.assigned
    .filter(a => !a.done)
    .map(
      a =>
        `<div class="banner warn">📌 <div><b>Мұғалімнен жеке тапсырма:</b> ${esc(taskById[a.taskId]?.title || "")}${
          a.note ? ` — <i>${esc(a.note)}</i>` : ""
        } <div style="margin-top:6px"><button class="btn sm" data-act="openTask" data-id="${a.taskId}">Орындау</button></div></div></div>`
    )
    .join("")}
  <div class="grid g4">
    <div class="card kpi"><div class="lab">Ағымдағы деңгей</div><div class="val">${
      lv ? `<span class="lvl ${lv}" style="font-size:20px;height:36px;min-width:40px">${lv}</span>` : "—"
    }</div><div class="sub">${lv ? LEVELS[lv].desc : "Диагностикадан кейін анықталады"}</div></div>
    <div class="card kpi"><div class="lab">Шешілген тапсырмалар</div><div class="val">${M.solved}<span class="tiny"> / ${
    TASKS.length
  }</span></div><div class="bar"><i style="width:${(M.solved / TASKS.length) * 100}%"></i></div></div>
    <div class="card kpi"><div class="lab">Сәтті тексерулер</div><div class="val">${
      M.total ? M.successRate + "%" : "—"
    }</div><div class="sub">${M.total} тексеру</div></div>
    <div class="card kpi"><div class="lab">Диагностика</div><div class="val">${
      st.diag ? st.diag.percent + "%" : "—"
    }</div><div class="sub">${st.diag ? fmtDate(st.diag.date) : "тапсырылмаған"}</div></div>
  </div>
  <div class="grid g2 mt">
    <div class="card">
      <h3>🚀 Келесі қадам</h3>
      ${
        nt
          ? `<p class="muted small">${esc(nt.why)}</p><div class="row"><span class="lvl ${nt.task.level}">${nt.task.level}</span><b>${esc(
              nt.task.title
            )}</b></div><p class="small muted">${esc(nt.task.prompt)}</p><button class="btn pri" data-act="openTask" data-id="${
              nt.task.id
            }">Тренажерде ашу →</button>`
          : `<p>🎉 Барлық тапсырма шешілді! Керемет нәтиже.</p>`
      }
    </div>
    <div class="card">
      <h3>💡 Саған ЖИ-ұсыныстар</h3>
      ${studentTips(st, M)}
    </div>
  </div>
  <div class="grid g2 mt">
    <div class="card"><h3>📈 Тақырыптар бойынша меңгеру</h3>${objBars(M)}</div>
    <div class="card"><h3>🕑 Соңғы әрекеттер</h3>${
      st.attempts.length
        ? `<div class="timeline" style="margin-bottom:10px">${st.attempts
            .slice(-40)
            .map(
              a =>
                `<i title="${esc(taskById[a.taskId]?.title)} · ${
                  a.ok ? "сәтті" : a.cat ? ERROR_CATS[a.cat]?.label : ""
                }" style="background:${a.ok ? "var(--grn)" : (a.cat && ERROR_CATS[a.cat]?.color) || "#ccc"}"></i>`
            )
            .join("")}</div>
      ${st.attempts
        .slice(-5)
        .reverse()
        .map(
          a =>
            `<div class="row small" style="padding:5px 0;border-bottom:1px solid #f1f5f9">${a.ok ? "✅" : "❌"} <span class="lvl ${
              a.level
            }">${a.level}</span> ${esc(taskById[a.taskId]?.title)} <span class="spacer"></span><span class="tiny">${ago(
              a.ts
            )}</span></div>`
        )
        .join("")}`
        : `<div class="empty"><div class="big">🌱</div>Әлі әрекет жоқ. Тренажерден бастаңыз!</div>`
    }</div>
  </div>`;
}

/* ═══════════ ОҚУШЫ: Диагностика ═══════════ */
function vDiag(V: HTMLElement) {
  const st = me();
  if (st.diag && !S.diagRetake) {
    const d = st.diag;
    V.innerHTML = `<div class="grid g2">
      <div class="card"><h3>Нәтиже: ${d.total} / ${d.max} (${d.percent}%)</h3><p>Ұсынылған бастапқы деңгей: <span class="lvl ${d.level}">${
      d.level
    }</span> — ${LEVELS[d.level].desc}.</p>
        ${OBJECTIVES.map(o => {
          const v = d.byObj[o.code]?.percent ?? 0;
          return `<div class="hbar"><span>${o.code} · ${esc(o.short)}</span><div class="bar"><i style="width:${v}%;background:${
            v < 50 ? "var(--red)" : v < 75 ? "var(--yel)" : "var(--grn)"
          }"></i></div><b>${v}%</b></div>`;
        }).join("")}
        <div class="row mt"><a class="btn pri" href="#/trainer">Тренажерге өту →</a><button class="btn" data-act="retake">Қайта тапсыру</button></div></div>
      <div class="card"><h3>Жауаптарды талдау</h3>${DIAGNOSTIC_TEST.map((q, i) => {
        const ok = d.answers[q.id] === q.correct;
        return `<div class="small" style="padding:6px 0;border-bottom:1px solid #f1f5f9">${ok ? "✅" : "❌"} <b>${i + 1}.</b> ${esc(q.q)} ${
          ok ? "" : `<br><span class="muted">Дұрыс жауап: <b>${esc(q.options[q.correct])}</b></span>`
        }</div>`;
      }).join("")}</div>
    </div>`;
    return;
  }
  V.innerHTML = `<div class="banner info">ℹ️ <div>12 сұрақ — 4 оқу мақсаты бойынша 3-тен. Әр сұраққа бір жауап таңдаңыз. Нәтижесі сіздің бастапқы деңгейіңізді анықтайды.</div></div>
    <form id="diagForm">${DIAGNOSTIC_TEST.map(
      (q, i) => `
      <div class="card q-card"><div class="row"><span class="tag pri">${q.obj}</span><b>${i + 1}. ${esc(q.q)}</b></div>
      ${q.code ? `<pre>${esc(q.code)}</pre>` : ""}
      ${q.options
        .map(
          (o, k) =>
            `<label class="opt ${S.diagAnswers[q.id] === k ? "sel" : ""}"><input type="radio" name="${q.id}" value="${k}" ${
              S.diagAnswers[q.id] === k ? "checked" : ""
            }> ${esc(o)}</label>`
        )
        .join("")}</div>`
    ).join("")}
      <div class="row"><span class="muted small" id="diagCount"></span><span class="spacer"></span><button class="btn pri lg">Аяқтау және нәтижені көру</button></div></form>`;

  const upd = () => {
    const dc = $("#diagCount");
    if (dc) dc.textContent = `Жауап берілді: ${Object.keys(S.diagAnswers).length} / ${DIAGNOSTIC_TEST.length}`;
  };
  upd();

  const diagForm = $<HTMLFormElement>("#diagForm");
  if (diagForm) {
    diagForm.addEventListener("change", e => {
      const target = e.target as HTMLInputElement;
      if (target.type !== "radio") return;
      S.diagAnswers[target.name] = +target.value;
      $$<HTMLInputElement>(`input[name="${target.name}"]`).forEach(r => r.closest(".opt")?.classList.toggle("sel", r.checked));
      upd();
    });
    diagForm.onsubmit = e => {
      e.preventDefault();
      const miss = DIAGNOSTIC_TEST.findIndex(q => S.diagAnswers[q.id] == null);
      if (miss >= 0) {
        toast(`${miss + 1}-сұраққа жауап берілмеді`, "err");
        $$(".q-card")[miss]?.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
      const res = Analytics.scoreDiag({ ...S.diagAnswers });
      const cur = me();
      cur.diag = res;
      if (!cur.level || S.diagRetake) {
        cur.level = res.level;
        cur.levelHistory.push({ ts: Date.now(), level: res.level, why: "Диагностика нәтижесі" });
      }
      cur.lastActive = Date.now();
      Store.save();
      S.diagAnswers = {};
      S.diagRetake = false;
      toast(`Тест аяқталды: ${res.percent}%. Деңгей: ${cur.level}`, "ok");
      render();
    };
  }
}

/* ═══════════ ОҚУШЫ: Тренажер ═══════════ */
const draftKey = (code: string, id: string) => `sb.draft.${code}.${id}`;

function nudge(html: string, type = "info", withHint = false) {
  const n = $("#nudge");
  if (!n) return;
  n.innerHTML = `<div class="banner ${type}"><div style="flex:1">${html}</div>${
    withHint ? `<button class="btn sm acc" data-act="hint">💡 Кеңес алу</button>` : ""
  }</div>`;
}

function bindEditor(ta: HTMLTextAreaElement, gutter: HTMLElement, onSave: (v: string) => void) {
  const lines = () => {
    const n = ta.value.split("\n").length;
    const bad = S.tr.lastResult?.firstBad?.line;
    gutter.innerHTML = Array.from({ length: n }, (_, i) => (i + 1 === bad ? `<span class="bad">${i + 1}</span>` : String(i + 1))).join("\n");
  };
  let t: ReturnType<typeof setTimeout>;
  ta.addEventListener("input", () => {
    lines();
    clearTimeout(t);
    t = setTimeout(() => onSave(ta.value), 300);
  });
  ta.addEventListener("scroll", () => {
    gutter.scrollTop = ta.scrollTop;
  });
  ta.addEventListener("keydown", e => {
    const { selectionStart: s, selectionEnd: en, value: v } = ta;
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      ACT.check(ta);
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      const ls = v.lastIndexOf("\n", s - 1) + 1;
      if (e.shiftKey) {
        const block = v.slice(ls, en);
        const out = block.replace(/^ {1,4}/gm, "");
        ta.setRangeText(out, ls, en, "end");
        ta.selectionStart = ls;
      } else if (s !== en && v.slice(s, en).includes("\n")) {
        const block = v.slice(ls, en);
        const out = block.replace(/^/gm, "    ");
        ta.setRangeText(out, ls, en, "select");
      } else {
        ta.setRangeText("    ", s, en, "end");
      }
      ta.dispatchEvent(new Event("input"));
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      const ls = v.lastIndexOf("\n", s - 1) + 1;
      const line = v.slice(ls, s);
      let ind = (line.match(/^ */) || [""])[0];
      if (/:\s*(#.*)?$/.test(line)) ind += "    ";
      ta.setRangeText("\n" + ind, s, en, "end");
      ta.dispatchEvent(new Event("input"));
      return;
    }
    if (e.key === "Backspace" && s === en && s > 0) {
      const ls = v.lastIndexOf("\n", s - 1) + 1;
      const before = v.slice(ls, s);
      if (before.length && /^ +$/.test(before) && before.length % 4 === 0) {
        e.preventDefault();
        ta.setRangeText("", s - 4, s, "end");
        ta.dispatchEvent(new Event("input"));
      }
    }
  });
  lines();
}

async function waitPython(btn?: HTMLButtonElement | null): Promise<boolean> {
  if (Runner.state === "ready") return true;
  const con = $("#console");
  if (con) con.textContent = "⏳ Python жүктелуде (алғашқы рет 10–30 секунд)…";
  if (btn) btn.disabled = true;
  try {
    await Runner.start();
    return true;
  } catch (e) {
    if (con) {
      con.innerHTML = `<span class="e">Python жүктелмеді: ${esc(
        (e as Error).message
      )}\nИнтернет байланысын тексеріп, бетті жаңартыңыз.</span>`;
    }
    return false;
  } finally {
    if (btn) btn.disabled = false;
  }
}

function showResult(res: CheckResult, task: Task) {
  const con = $("#console");
  if (!con) return;
  const fb = res.firstBad;
  if (res.passed) {
    con.innerHTML = `✅ Барлық ${res.results.length} тест сәтті өтті!`;
  } else if (fb && (fb.etype === "Timeout" || fb.etype === "StepLimit")) {
    con.innerHTML = `<span class="e">⛔ Шексіз цикл: бағдарлама тоқтамады (тест: ${esc(fb.desc)}).</span>`;
  } else if (fb && fb.etype) {
    con.innerHTML = `${esc(fb.got || "")}<span class="e">${fb.got ? "\n" : ""}⛔ ${esc(fb.etype)}${
      fb.line ? ` (${fb.line}-жол)` : ""
    }: ${esc(fb.err || "")}</span>`;
  } else if (fb) {
    con.innerHTML = `${esc(fb.got) || "<span class='tiny'>(бос)</span>"}`;
  }
  const testsBox = $("#testsBox");
  if (testsBox) {
    testsBox.innerHTML = `<h4>Тесттер</h4><div class="tests">${task.tests
      .map((t, i) => {
        const r = res.results[i];
        if (!r) return `<div class="test"><span>⏸</span><div class="muted">Тест ${i + 1}: ${esc(t[2])} — орындалмады</div></div>`;
        return `<div class="test ${r.ok ? "ok" : "bad"}"><span>${r.ok ? "✅" : "❌"}</span><div><b>Тест ${i + 1}: ${esc(
          r.desc
        )}</b>${
          r.ok
            ? ""
            : `<div class="grid g2" style="gap:8px;margin-top:4px"><div>Күтілген:<pre>${esc(r.expected)}</pre></div><div>Алынған:<pre>${esc(
                r.etype ? (r.etype === "Timeout" || r.etype === "StepLimit" ? "шексіз цикл" : r.etype) : r.got || "(бос)"
              )}</pre></div></div>`
        }</div></div>`;
      })
      .join("")}</div>`;
  }
  const ta = $("#code");
  if (ta) ta.dispatchEvent(new Event("input"));
}

function feedbackHtml(res: CheckResult, ex: ReturnType<typeof AI.explain>, task: Task): string {
  if (res.passed) {
    const tips = {
      A: "Енді осы тақырыптың B деңгейіндегі тапсырмасын байқап көр.",
      B: "Жарайсың! Шекаралық мәндермен (0, 1, үлкен сандар) өзің тексеріп көр.",
      C: "Күрделі есепті шештің! Сыныптасыңа түсіндіріп бере аласың ба?",
    };
    return `<b>✅ Дұрыс шешім!</b><p>${tips[task.level]}</p>`;
  }
  const ta = $<HTMLTextAreaElement>("#code");
  const issues = AI.analyze(ta?.value || "", task)
    .filter(i => i.kind !== "info")
    .slice(0, 3);
  return (
    `<b>⛔ ${esc(ex?.title)}</b><p><b>Неліктен:</b> ${esc(ex?.why)}</p><p><b>Қалай түзетуге болады:</b> ${esc(ex?.fix)}</p>` +
    (issues.length ? `<p class="small"><b>Кодта байқалғаны:</b></p><ul class="small">${issues.map(i => `<li>${esc(i.text)}</li>`).join("")}</ul>` : "") +
    `<p class="tip">Әрекет: ${S.tr.fails}. ${S.tr.fails >= 2 ? "Кеңес батырмасын қолдан." : "Қайта байқап көр!"}</p>`
  );
}

function recordHint(task: Task) {
  const st = me();
  st.hints.push({ ts: Date.now(), taskId: task.id, step: S.tr.hintStep });
  S.tr.hintStep = Math.min(3, S.tr.hintStep + 1);
  Store.save();
  const b = $$("[data-act='hint']").find(x => x.textContent?.includes("/3"));
  if (b) b.innerHTML = `💡 Кеңес (${S.tr.hintStep}/3)`;
}

function syncLevelBadges(st: StudentRecord) {
  const badge = $("#trainerLevelBadge");
  if (badge && st.level) {
    badge.className = `lvl ${st.level}`;
    badge.textContent = st.level;
    const desc = $("#trainerLevelDesc");
    if (desc) desc.textContent = LEVELS[st.level].desc;
  }
  const sideWho = $("#sideWhoLevel");
  if (sideWho) sideWho.textContent = `${st.cls || ""} · деңгей ${st.level || "—"}`;
}

function adaptUp(st: StudentRecord): string {
  if (st.level === "C") return "";
  const since = st.levelHistory.at(-1)?.ts || 0;
  const solvedHere = new Set(st.attempts.filter(a => a.ok && a.ts >= since && a.level === st.level).map(a => a.taskId));
  if (solvedHere.size >= 2) {
    const nl = st.level === "A" ? "B" : "C";
    st.level = nl;
    st.levelHistory.push({ ts: Date.now(), level: nl, why: `${solvedHere.size} тапсырма сәтті орындалды` });
    syncLevelBadges(st);
    return `<br>⬆️ <b>Деңгейің көтерілді: ${nl}!</b> ${LEVELS[nl].desc}.`;
  }
  return `<br><span class="small">Деңгейді көтеру үшін ${st.level} деңгейінде тағы ${2 - solvedHere.size} тапсырма шеш.</span>`;
}

function adaptDown(st: StudentRecord, task: Task): string {
  if (S.tr.fails < 3 || st.level === "A" || task.level !== st.level || S.tr.downgraded) return "";
  const nl = st.level === "C" ? "B" : "A";
  st.level = nl;
  st.levelHistory.push({ ts: Date.now(), level: nl, why: `«${task.title}» тапсырмасында 3 сәтсіз әрекет` });
  S.tr.downgraded = true;
  syncLevelBadges(st);
  const solved = new Set(st.attempts.filter(a => a.ok).map(a => a.taskId));
  const easier = TASKS.find(t => t.obj === task.obj && t.level === nl && !solved.has(t.id)) || TASKS.find(t => t.obj === task.obj && t.level === nl);
  return `↘️ <b>Деңгей уақытша ${nl}-ға ауыстырылды.</b> Бұл жаза емес: алдымен базалық дағдыны бекітеміз, сосын қайта көтерілесің. ${
    easier ? `<div style="margin-top:8px"><button class="btn sm" data-act="openTask" data-id="${easier.id}">Жеңілірек тапсырма: ${esc(easier.title)}</button></div>` : ""
  }`;
}

function vTrainer(V: HTMLElement) {
  const st = me();
  if (!st.level) {
    st.level = "B";
    st.levelHistory.push({ ts: Date.now(), level: "B", why: "Бастапқы деңгей (диагностикасыз)" });
    Store.save();
  }
  Runner.start().catch(() => {});
  if (!S.tr.taskId || !taskById[S.tr.taskId]) {
    const nt = nextTask(st);
    S.tr.taskId = (nt ? nt.task : TASKS[0]).id;
    S.tr.reset = true;
  }
  if (S.tr.reset) {
    Object.assign(S.tr, {
      fails: 0,
      start: Date.now(),
      hintStep: 0,
      lastResult: null,
      nudged: false,
      feedback: "",
      reset: false,
      downgraded: false,
    });
  }
  const task = taskById[S.tr.taskId!];
  const solved = new Set(st.attempts.filter(a => a.ok).map(a => a.taskId));
  const tried = new Set(st.attempts.map(a => a.taskId));
  const assigned = new Set(st.assigned.filter(a => !a.done).map(a => a.taskId));
  const rec = nextTask(st)?.task.id;
  const code = localStorage.getItem(draftKey(st.code, task.id)) ?? task.starter;

  V.innerHTML = `
  <div class="trainer">
    <div class="card tlist">
      <div class="row" style="margin-bottom:8px"><b>Менің деңгейім:</b><span class="lvl ${st.level}" id="trainerLevelBadge">${st.level}</span><span class="tiny" id="trainerLevelDesc">${
    LEVELS[st.level].desc
  }</span></div>
      ${OBJECTIVES.map(
        o => `<div class="tobj"><h4>${o.code} · ${esc(o.short)}</h4>
        ${TASKS.filter(t => t.obj === o.code)
          .map(
            t =>
              `<div class="titem ${t.id === task.id ? "on" : ""} ${t.id === rec ? "rec" : ""}" data-act="pickTask" data-id="${t.id}" title="${
                t.id === rec ? "Ұсынылған келесі тапсырма" : ""
              }">
          <span class="lvl ${t.level}">${t.level}</span><span>${esc(t.title)}</span><span class="st">${
                assigned.has(t.id) ? "📌" : solved.has(t.id) ? "✅" : tried.has(t.id) ? "🟡" : ""
              }</span></div>`
          )
          .join("")}</div>`
      ).join("")}
      <div class="legend"><span>✅ шешілді</span><span>🟡 басталды</span><span>📌 мұғалімнен</span><span style="color:var(--acc)">▍ ұсынылған</span></div>
    </div>
    <div>
      <div class="card">
        <div class="task-head"><span class="lvl ${task.level}">${task.level}</span><div><h2 style="margin:0">${esc(
    task.title
  )}</h2><div class="tiny">${task.obj} · ${esc(objByCode[task.obj].title)}</div></div><span class="spacer"></span>${
    solved.has(task.id) ? `<span class="tag green">✅ Шешілген</span>` : ""
  }</div>
        <div class="prompt">${esc(task.prompt)}</div>
        <div class="examples">${task.tests
          .slice(0, 2)
          .map(t => `<div class="ex"><b>Енгізу:</b><pre>${esc(t[0])}</pre><b>Шығу:</b><pre>${esc(t[1])}</pre></div>`)
          .join("")}</div>
        <div id="nudge"></div>
        <div class="editor"><div class="gutter" id="gutter"></div><textarea class="code-area" id="code" spellcheck="false" autocapitalize="off" autocomplete="off">${esc(
          code
        )}</textarea></div>
        <div class="toolbar">
          <button class="btn pri" data-act="check" id="checkBtn">✔ Тексеру <span class="tiny" style="color:#c7d2fe">Ctrl+Enter</span></button>
          <button class="btn" data-act="runOnce">▶ Іске қосу</button>
          <button class="btn acc" data-act="hint">💡 Кеңес (${Math.min(S.tr.hintStep, 3)}/3)</button>
          <span class="spacer"></span>
          <button class="btn ghost sm" data-act="resetCode">↺ Бастапқы код</button>
        </div>
        <details><summary class="small muted" style="cursor:pointer">Өз енгізу деректеріммен іске қосу</summary>
          <textarea class="input stdin" id="stdin" placeholder="Әр мәнді жаңа жолға жазыңыз">${esc(task.tests[0][0])}</textarea></details>
        <h4 class="mt">Консоль</h4><div class="console" id="console">Кодты жазып, «Тексеру» батырмасын басыңыз.</div>
        <div id="testsBox" class="mt"></div>
      </div>
    </div>
    <div class="ai-col">
      <div class="ai-box">
        <h4>🤖 ЖИ-көмекші</h4>
        <div class="ai-msg" id="aiFeedback">${
          S.tr.feedback ||
          `Мен сенің кодыңды бақылап отырмын. Қате шықса — себебін қазақша түсіндіріп, қалай түзетуді айтамын. Қиналсаң, «💡 Кеңес» бас.`
        }</div>
      </div>
      <div class="card mt" style="padding:14px">
        <h4>Сұрақ қою</h4>
        <div class="chips">${[
          "кодымды тексер",
          "кеңес",
          task.obj === "8.3.1.1" ? "elif" : task.obj === "8.3.2.1" ? "while" : task.obj === "8.3.3.1" ? "range" : "break",
          "шексіз цикл",
        ]
          .map(k => `<span class="chip" data-ask="${esc(k)}">${esc(k)}</span>`)
          .join("")}</div>
        <div id="miniLog" class="small" style="max-height:340px;overflow:auto"></div>
        <form id="miniForm" class="row" style="margin-top:8px;flex-wrap:nowrap"><input class="input" id="miniInput" placeholder="Мысалы: range қалай жұмыс істейді?" autocomplete="off"><button class="btn pri sm">→</button></form>
      </div>
    </div>
  </div>`;

  const codeEl = $<HTMLTextAreaElement>("#code")!;
  const gutterEl = $("#gutter")!;
  bindEditor(codeEl, gutterEl, v => localStorage.setItem(draftKey(st.code, task.id), v));

  const miniForm = $<HTMLFormElement>("#miniForm");
  if (miniForm) {
    miniForm.onsubmit = e => {
      e.preventDefault();
      const inp = $<HTMLInputElement>("#miniInput")!;
      const q = inp.value.trim();
      if (!q) return;
      inp.value = "";
      const ans = AI.chat(q, { task, code: codeEl.value, lastResult: S.tr.lastResult, student: me(), hintStep: S.tr.hintStep });
      if (/кеңес|көмектес|hint|подсказ/i.test(q)) recordHint(task);
      const cur = me();
      cur.chats = (cur.chats || 0) + 1;
      Store.save();
      $("#miniLog")?.insertAdjacentHTML(
        "afterbegin",
        `<div class="msg me" style="max-width:100%;margin:6px 0">${esc(q)}</div><div class="msg bot" style="max-width:100%;margin:6px 0">${ans}</div>`
      );
    };
  }
  if (S.tr.lastResult) showResult(S.tr.lastResult, task);

  nudgeTimer = setInterval(() => {
    if (S.tr.nudged || solved.has(task.id)) return;
    if (Date.now() - S.tr.start > 120000) {
      S.tr.nudged = true;
      nudge("⏱ Тапсырмаға 2 минуттан астам уақыт кетті. ЖИ-кеңесті қолданып көр — бұл ұят емес, оқудың бір бөлігі!", "warn", true);
    }
  }, 5000);
}

/* ═══════════ ОҚУШЫ: ЖИ-көмекші (толық чат) ═══════════ */
function vStudentAI(V: HTMLElement) {
  const st = me();
  if (!S.chat.length) S.chat.push({ me: false, html: AI.chat("сәлем") });
  V.innerHTML = `<div class="grid" style="grid-template-columns:minmax(0,1fr) 300px">
    <div class="card chat"><div class="log" id="chatLog">${S.chat.map(m => `<div class="msg ${m.me ? "me" : "bot"}">${m.html}</div>`).join("")}</div>
      <form class="compose" id="chatForm"><input class="input" id="chatInput" placeholder="Сұрағыңды жаз… (мысалы: while мен for айырмасы неде?)" autocomplete="off"><button class="btn pri">Жіберу</button></form></div>
    <div><div class="card"><h4>Жылдам сұрақтар</h4><div class="chips">${[
      "if",
      "elif",
      "while",
      "for",
      "range",
      "break",
      "continue",
      "шегініс",
      "шексіз цикл",
      "input",
      "% және //",
      "цифрлар",
      "факториал",
      "жай сан",
      "трассировка",
      "менің прогресім",
      "жаттығу бер",
      "деңгейлер",
    ]
      .map(k => `<span class="chip" data-ask="${esc(k)}">${esc(k)}</span>`)
      .join("")}</div></div>
      <div class="card mt small"><h4>ЖИ-көмекші не істей алады?</h4><ul style="padding-left:18px;margin:0;list-style:disc"><li>Python тақырыптарын мысалмен түсіндіреді</li><li>Қате хабарламасын (мысалы, <code class="k">IndentationError</code>) қазақшаға аударып, себебін айтады</li><li>Тренажердегі кодыңды талдайды</li><li>Жаттығу сұрақтарын береді</li><li>Сенің прогресің туралы айтады</li></ul><p class="tiny">Дайын жауап бермейді — өзің ойлануға көмектеседі.</p></div></div>
  </div>`;
  const log = $("#chatLog")!;
  log.scrollTop = log.scrollHeight;
  const chatForm = $<HTMLFormElement>("#chatForm");
  const chatInput = $<HTMLInputElement>("#chatInput");
  if (chatForm && chatInput) {
    chatForm.onsubmit = e => {
      e.preventDefault();
      const q = chatInput.value.trim();
      if (!q) return;
      chatInput.value = "";
      const task = S.tr.taskId ? taskById[S.tr.taskId] : null;
      const code = task ? localStorage.getItem(draftKey(st.code, task.id)) : null;
      S.chat.push({ me: true, html: esc(q) });
      log.insertAdjacentHTML("beforeend", `<div class="msg me">${esc(q)}</div><div class="typing" id="typing">ЖИ ойлануда…</div>`);
      log.scrollTop = log.scrollHeight;
      setTimeout(() => {
        const ans = AI.chat(q, { task, code, lastResult: S.tr.lastResult, student: st, hintStep: S.tr.hintStep });
        st.chats = (st.chats || 0) + 1;
        st.lastActive = Date.now();
        Store.save();
        S.chat.push({ me: false, html: ans });
        $("#typing")?.remove();
        log.insertAdjacentHTML("beforeend", `<div class="msg bot">${ans}</div>`);
        log.scrollTop = log.scrollHeight;
      }, 350);
    };
    chatInput.focus();
  }
}

/* ═══════════ ОҚУШЫ: Нәтижені жіберу ═══════════ */
function vShare(V: HTMLElement) {
  const st = me();
  const code = encodeShare(Store.exportStudent(st.code));
  V.innerHTML = `<div class="grid g2">
    <div class="card"><h3>📤 Нәтижені мұғалімге жіберу</h3>
      <p class="muted">Сайт серверсіз жұмыс істейді, сондықтан нәтижелер осы браузерде сақталады. Мұғалім сіздің нәтижеңізді көруі үшін төмендегі тәсілдердің бірін қолданыңыз:</p>
      <ol class="small" style="padding-left:20px;list-style:decimal"><li><b>Файл:</b> «Файлды жүктеу» батырмасын басып, файлды мұғалімге жіберіңіз (WhatsApp, Telegram, Kundelik, флешка).</li><li><b>Код:</b> мәтіндік кодты көшіріп, мұғалімге хабарламамен жіберіңіз.</li><li>Егер сынып бір компьютерді (немесе мұғалімнің компьютерін) қолданса, ештеңе жіберудің қажеті жоқ — нәтиже бірден мұғалім панелінде көрінеді.</li></ol>
      <div class="row"><button class="btn pri" data-act="dlSelf">⬇ Файлды жүктеу</button><button class="btn" data-act="copyShare">📋 Кодты көшіру</button></div></div>
    <div class="card"><h3>Нәтиже коды</h3><textarea class="input share" id="shareCode" readonly>${esc(code)}</textarea>
      <p class="tiny">Кодта тек оқушы коды мен оқу нәтижелері бар — аты-жөніңіз жоқ.</p></div>
  </div>`;
}

/* ═══════════ Оқу мақсаттары (ортақ) ═══════════ */
function vGoals(V: HTMLElement) {
  const isT = S.sess?.role === "teacher";
  V.innerHTML = `<div class="card"><h3>Платформадағы жеке оқу траекториясы</h3>
    <div class="steps"><div class="step"><b>1. Диагностика</b><span class="small muted">12 сұрақтық тест бастапқы деңгейді (A/B/C) анықтайды; тренажерде қате түрлері мен уақыт тіркеледі.</span></div>
    <div class="step"><b>2. Адаптивті түзету</b><span class="small muted">2 қате немесе 2 минуттан соң ЖИ-кеңес; бір тапсырмада 3 сәтсіз әрекеттен кейін деңгей төмендейді.</span></div>
    <div class="step"><b>3. Бекіту</b><span class="small muted">Деңгейде 2 тапсырманы шешкен соң деңгей көтеріледі; оқушы БЖБ/ТЖБ тапсырмаларына дайындалады.</span></div></div></div>
  <div class="grid g2 mt">${OBJECTIVES.map(
    o => `<div class="card obj-card"><span class="tag pri">${o.code}</span><h3 style="margin-top:8px">${esc(o.title)}</h3><p class="small muted">${esc(
      o.description
    )}</p>
    <p class="small"><b>Бағалау:</b> ${esc(o.assessment)}<br><b>Назар:</b> ${esc(o.focus)}</p>
    <div class="lv">${(["A", "B", "C"] as const)
      .map(
        L =>
          `<div><span class="lvl ${L}">${L}</span><div style="margin-top:4px">${TASKS.filter(t => t.obj === o.code && t.level === L)
            .map(t => (isT ? esc(t.title) : `<a href="#/trainer" data-act="openTask" data-id="${t.id}">${esc(t.title)}</a>`))
            .join("<br>")}</div></div>`
      )
      .join("")}</div></div>`
  ).join("")}</div>`;
}

/* ═══════════ МҰҒАЛІМ: Сынып аналитикасы ═══════════ */
function classFilter(list: StudentRecord[]) {
  return S.filter ? list.filter(s => s.cls === S.filter) : list;
}
function classSelect() {
  const cls = [...new Set(Store.students().map(s => s.cls).filter(Boolean))].sort();
  return `<select class="input" style="width:auto" id="clsSel"><option value="">Барлық сыныптар</option>${cls
    .map(c => `<option ${S.filter === c ? "selected" : ""}>${esc(c)}</option>`)
    .join("")}</select>`;
}
function bindClassSelect() {
  const el = $<HTMLSelectElement>("#clsSel");
  if (el) {
    el.onchange = () => {
      S.filter = el.value;
      render();
    };
  }
}

function emptyClass(V: HTMLElement) {
  V.innerHTML = `<div class="card empty"><div class="big">📭</div><h3>Әзірге оқушы деректері жоқ</h3>
    <p>Оқушылар осы құрылғыда кіріп жұмыс істегенде немесе сіз олардың нәтиже файлдарын импорттағанда аналитика пайда болады.</p>
    <div class="row" style="justify-content:center"><a class="btn pri" href="#/data">Нәтижелерді импорттау</a><button class="btn" data-act="seed">Демо-деректерді жүктеу</button></div></div>`;
}

function classSummary(
  C: ReturnType<typeof Analytics.classStats>,
  topErr: [string, number] | undefined,
  weakObj: [string, number | null] | undefined
) {
  const p: string[] = [];
  p.push(`Сыныпта ${C.n} оқушы, оның ${C.active}-і платформада жұмыс істеген.`);
  if (C.diagAvg != null) p.push(`Диагностиканың орташа нәтижесі — ${C.diagAvg}%.`);
  if (weakObj && weakObj[1] != null) {
    p.push(`Ең әлсіз оқу мақсаты — ${weakObj[0]} «${objByCode[weakObj[0]].short}» (${weakObj[1]}%): ${Analytics.OBJ_RECS[weakObj[0]]}`);
  }
  if (topErr) {
    const k = topErr[0] as ErrorCategory;
    p.push(`Жиі кездесетін қате — ${ERROR_CATS[k].label.toLowerCase()} (${topErr[1]} рет). Ұсыныс: ${Analytics.ERR_RECS[k].a[0]}`);
  }
  if (C.red) p.push(`${C.red} оқушы жоғары қауіп аймағында — оларға сабақ ішінде жеке көмек пен жеке тапсырма беру ұсынылады.`);
  return esc(p.join(" "));
}

function riskCard(s: StudentRecord, r: ReturnType<typeof Analytics.risk>) {
  return `<div class="risk-card" data-act="openStudent" data-code="${esc(s.code)}"><div class="score ${Analytics.ZONE[r.zone].cls}">${
    r.zone === "none" ? "—" : r.score
  }</div>
    <div><div class="row"><b>${esc(s.code)}</b><span class="tiny">${esc(s.cls || "")}</span>${
    s.level ? `<span class="lvl ${s.level}">${s.level}</span>` : ""
  }<span class="tag ${Analytics.ZONE[r.zone].cls}">${Analytics.ZONE[r.zone].label}</span></div>
    <div class="small muted">${esc(r.reasons.slice(0, 3).join(" · ") || "—")}</div></div><span>›</span></div>`;
}

function vOverview(V: HTMLElement) {
  const list = classFilter(Store.students());
  if (!list.length) return emptyClass(V);
  const C = Analytics.classStats(list);
  const errTotal = Object.values(C.errs).reduce((a, b) => a + (b || 0), 0);
  const top = C.rs.filter(x => x.r.zone === "red" || x.r.zone === "yellow").sort((a, b) => b.r.score - a.r.score).slice(0, 6);
  const topErr = (Object.entries(C.errs) as [string, number][]).sort((a, b) => b[1] - a[1])[0];
  const weakObj = Object.entries(C.objAvg)
    .filter(([, v]) => v != null)
    .sort((a, b) => (a[1] ?? 0) - (b[1] ?? 0))[0];

  V.innerHTML = `
  <div class="row" style="margin-bottom:14px">${classSelect()}<span class="spacer"></span><button class="btn sm" data-act="csv">⬇ Excel (CSV)</button><button class="btn sm" data-act="printPage">🖨 Басып шығару</button></div>
  <div class="grid g4">
    <div class="card kpi"><div class="lab">Оқушылар</div><div class="val">${C.n}</div><div class="sub">белсенді: ${C.active}</div></div>
    <div class="card kpi"><div class="lab">Орташа диагностика</div><div class="val">${pct(C.diagAvg)}</div><div class="sub">${
    list.filter(s => s.diag).length
  } оқушы тапсырды</div></div>
    <div class="card kpi"><div class="lab">Сәтті тексерулер</div><div class="val">${pct(C.success)}</div><div class="sub">${
    C.attempts
  } тексеру барлығы</div></div>
    <div class="card kpi red"><div class="lab">Көмек қажет</div><div class="val">${C.red}<span class="tiny"> + ${
    C.yellow
  } назарда</span></div><div class="sub"><a href="#/help">Ұсыныстарды көру →</a></div></div>
  </div>
  <div class="card mt" style="background:linear-gradient(135deg,#eef2ff,#ecfeff)"><h3>🤖 ЖИ-қорытынды</h3><p>${classSummary(
    C,
    topErr,
    weakObj
  )}</p></div>
  <div class="grid g2 mt">
    <div class="card"><h3>🎯 Оқу мақсаттары бойынша орташа меңгеру</h3>
      ${OBJECTIVES.map(o => {
        const v = C.objAvg[o.code];
        return `<div class="hbar"><span>${o.code} · ${esc(o.short)}</span><div class="bar"><i style="width:${v || 0}%;background:${
          v == null ? "#cbd5e1" : v < 40 ? "var(--red)" : v < 70 ? "var(--yel)" : "var(--grn)"
        }"></i></div><b>${pct(v)}</b></div>`;
      }).join("")}
      <p class="tiny">Меңгеру = шешілген тапсырмалар (деңгей салмағымен) 70% + диагностика 30%</p></div>
    <div class="card"><h3>⛔ Қате түрлерінің үлесі</h3>
      ${
        errTotal
          ? (Object.entries(ERROR_CATS) as [ErrorCategory, { label: string; color: string }][])
              .map(([k, c]) => {
                const v = C.errs[k] || 0;
                const p = Math.round((v / errTotal) * 100);
                return `<div class="hbar"><span><span class="dot" style="background:${c.color}"></span> ${esc(
                  c.label
                )}</span><div class="bar"><i style="width:${p}%;background:${c.color}"></i></div><b>${p}%</b></div>`;
              })
              .join("")
          : `<p class="muted">Қателер тіркелмеген.</p>`
      }</div>
  </div>
  <div class="grid g2 mt">
    <div class="card"><h3>📶 Деңгейлер бойынша бөліну</h3>
      ${(["A", "B", "C", "—"] as const)
        .map(L => {
          const v = C.levels[L] || 0;
          const label = L === "—" ? "Анықталмаған" : `<span class="lvl ${L}">${L}</span> ${{ A: "базалық", B: "негізгі", C: "күрделі" }[L]}`;
          return `<div class="hbar"><span>${label}</span><div class="bar"><i style="width:${
            C.n ? (v / C.n) * 100 : 0
          }%;background:${L === "—" ? "#cbd5e1" : `var(--${L})`}"></i></div><b>${v}</b></div>`;
        })
        .join("")}
      <div class="legend mt"><span><span class="dot" style="background:var(--red)"></span>Жоғары қауіп: ${
        C.red
      }</span><span><span class="dot" style="background:var(--yel)"></span>Назар керек: ${
    C.yellow
  }</span><span><span class="dot" style="background:var(--grn)"></span>Тұрақты: ${C.green}</span></div></div>
    <div class="card"><h3>🚨 Бірінші кезекте көмек қажет</h3>
      ${top.length ? top.map(({ s, r }) => riskCard(s, r)).join("") : `<p class="muted">Қауіп аймағында оқушы жоқ 👍</p>`}</div>
  </div>`;
  bindClassSelect();
}

/* ═══════════ МҰҒАЛІМ: Оқушылар кестесі ═══════════ */
function vStudents(V: HTMLElement) {
  const list = classFilter(Store.students());
  if (!Store.students().length) return emptyClass(V);
  const rows = list.map(s => {
    const r = Analytics.risk(s);
    return { s, r, M: r.M };
  });
  const K = S.sort.key;
  const D = S.sort.dir;
  const val = (x: (typeof rows)[number]): string | number => {
    const map: Record<string, string | number> = {
      code: x.s.code,
      cls: x.s.cls,
      level: x.s.level || "Z",
      diag: x.s.diag?.percent ?? -1,
      total: x.M.total,
      success: x.M.successRate,
      solved: x.M.solved,
      hints: x.M.hintsUsed,
      score: x.r.zone === "none" ? -1 : x.r.score,
      last: x.M.lastTs,
    };
    return map[K] ?? 0;
  };
  rows.sort((a, b) => (val(a) > val(b) ? 1 : val(a) < val(b) ? -1 : 0) * D);
  const th = (k: string, t: string) => `<th data-act="sortBy" data-k="${k}">${t}${K === k ? (D > 0 ? " ▲" : " ▼") : ""}</th>`;

  V.innerHTML = `<div class="row" style="margin-bottom:14px">${classSelect()}<input class="input" style="width:200px" id="search" placeholder="Код бойынша іздеу…"><span class="spacer"></span><button class="btn sm" data-act="csv">⬇ Excel (CSV)</button></div>
  <div class="table-wrap"><table><thead><tr>${th("code", "Оқушы")}${th("cls", "Сынып")}${th("level", "Деңгей")}${th("diag", "Диагн.")}${OBJECTIVES.map(
    o => `<th title="${esc(o.title)}">${o.code}</th>`
  ).join("")}${th("total", "Тексеру")}${th("success", "Сәтті")}${th("solved", "Шешілді")}${th("hints", "Кеңес")}<th>Басым қате</th>${th(
    "score",
    "Қауіп"
  )}${th("last", "Соңғы")}</tr></thead>
  <tbody>${rows
    .map(
      ({ s, r, M }) => `<tr class="click" data-act="openStudent" data-code="${esc(s.code)}" data-search="${esc(s.code.toLowerCase())}">
    <td><b>${esc(s.code)}</b></td><td>${esc(s.cls || "")}</td><td>${s.level ? `<span class="lvl ${s.level}">${s.level}</span>` : "—"}</td><td class="num">${pct(
        s.diag?.percent
      )}</td>
    ${OBJECTIVES.map(o => {
      const v = M.byObj[o.code].mastery;
      return `<td class="num" style="color:${v == null ? "var(--ink3)" : v < 40 ? "var(--red)" : v < 70 ? "var(--yel)" : "var(--grn)"}">${pct(
        v
      )}</td>`;
    }).join("")}
    <td class="num">${M.total}</td><td class="num">${M.total ? M.successRate + "%" : "—"}</td><td class="num">${M.solved}/${
        TASKS.length
      }</td><td class="num">${M.hintsUsed}</td>
    <td>${
      M.topError
        ? `<span class="dot" style="background:${ERROR_CATS[M.topError].color}"></span> ${esc(ERROR_CATS[M.topError].label.split(" (")[0])}`
        : "—"
    }</td>
    <td><span class="tag ${Analytics.ZONE[r.zone].cls}">${r.zone === "none" ? "—" : r.score} · ${
        Analytics.ZONE[r.zone].label
      }</span></td><td class="tiny">${ago(M.lastTs)}</td></tr>`
    )
    .join("")}</tbody></table></div>
  <p class="tiny mt">Жолды басып, оқушының толық профилін, ЖИ-есебін және ұсыныстарды көріңіз. Баған атауын басып сұрыптаңыз.</p>`;
  bindClassSelect();
  const search = $<HTMLInputElement>("#search");
  if (search) {
    search.oninput = () => {
      const q = search.value.trim().toLowerCase();
      $$<HTMLTableRowElement>("tbody tr").forEach(tr => {
        tr.style.display = (tr.dataset.search || "").includes(q) ? "" : "none";
      });
    };
  }
}

/* ═══════════ МҰҒАЛІМ: Оқушы профилі ═══════════ */
function vStudent(V: HTMLElement) {
  const s = Store.student(S.params[0] || "");
  if (!s) {
    V.innerHTML = `<div class="card empty">Оқушы табылмады. <a href="#/students">Тізімге оралу</a></div>`;
    return;
  }
  const r = Analytics.risk(s);
  const M = r.M;
  const recs = Analytics.recommendations(s);
  const sug = Analytics.suggestTask(s);
  const errTotal = Object.values(M.errs).reduce((a, b) => a + (b || 0), 0);

  V.innerHTML = `
  <div class="row" style="margin-bottom:14px"><a class="btn sm" href="#/students">← Оқушылар</a><h2 style="margin:0 8px">${esc(
    s.code
  )}</h2><span class="muted">${esc(s.cls || "")}</span>${s.level ? `<span class="lvl ${s.level}">${s.level}</span>` : ""}<span class="tag ${
    Analytics.ZONE[r.zone].cls
  }">${Analytics.ZONE[r.zone].label} · ${r.score}/100</span>${s.seeded ? `<span class="tag">демо</span>` : ""}<span class="spacer"></span>
    <button class="btn sm" data-act="dlStudent" data-code="${esc(s.code)}">⬇ JSON</button><button class="btn sm" data-act="printPage">🖨</button><button class="btn sm danger" data-act="delStudent" data-code="${esc(
    s.code
  )}">Жою</button></div>
  <div class="grid g4">
    <div class="card kpi"><div class="lab">Диагностика</div><div class="val">${pct(s.diag?.percent)}</div><div class="sub">${
    s.diag ? fmtDate(s.diag.date) : "тапсырылмаған"
  }</div></div>
    <div class="card kpi"><div class="lab">Сәтті тексерулер</div><div class="val">${
      M.total ? M.successRate + "%" : "—"
    }</div><div class="sub">${M.okCount} / ${M.total}</div></div>
    <div class="card kpi"><div class="lab">Шешілген тапсырма</div><div class="val">${M.solved}<span class="tiny"> / ${
    TASKS.length
  }</span></div><div class="sub">бірінші әрекеттен: ${M.firstTry}</div></div>
    <div class="card kpi"><div class="lab">Динамика</div><div class="val" style="color:${
      M.trend != null && M.trend > 0 ? "var(--grn)" : M.trend != null && M.trend < 0 ? "var(--red)" : "inherit"
    }">${M.trend == null ? "—" : (M.trend > 0 ? "+" : "") + M.trend + "%"}</div><div class="sub">кеңес: ${M.hintsUsed} · орт. ${
    M.avgTime
  } сек · чат: ${s.chats || 0}</div></div>
  </div>
  <div class="card mt" style="background:linear-gradient(135deg,#eef2ff,#ecfeff)"><h3>🤖 ЖИ-есеп</h3><p>${esc(Analytics.aiReport(s))}</p>${
    r.reasons.length ? `<div class="row">${r.reasons.map(x => `<span class="tag">${esc(x)}</span>`).join("")}</div>` : ""
  }</div>
  <div class="grid g2 mt">
    <div class="card"><h3>🎯 Оқу мақсаттары бойынша меңгеру</h3>${objBars(M)}
      <table class="mt small"><tr><th>Мақсат</th><th>Диагн.</th><th>Тексеру</th><th>Шешілді</th><th>Қате</th></tr>${OBJECTIVES.map(o => {
        const b = M.byObj[o.code];
        return `<tr><td>${o.code}</td><td>${pct(b.diag)}</td><td>${b.attempts}</td><td>${b.solved}/6</td><td>${b.fails}</td></tr>`;
      }).join("")}</table></div>
    <div class="card"><h3>⛔ Қате түрлері</h3>${
      errTotal
        ? (Object.entries(ERROR_CATS) as [ErrorCategory, { label: string; color: string }][])
            .map(([k, c]) => {
              const v = M.errs[k] || 0;
              return `<div class="hbar"><span><span class="dot" style="background:${c.color}"></span> ${esc(
                c.label
              )}</span><div class="bar"><i style="width:${(v / errTotal) * 100}%;background:${c.color}"></i></div><b>${v}</b></div>`;
            })
            .join("")
        : `<p class="muted">Қате тіркелмеген.</p>`
    }
      <h4 class="mt">Әрекеттер хронологиясы</h4><div class="timeline">${
        s.attempts
          .map(
            a =>
              `<i title="${fmtDate(a.ts)} · ${esc(taskById[a.taskId]?.title)} · ${
                a.ok ? "сәтті" : esc((a.cat && ERROR_CATS[a.cat]?.label) || "")
              }" style="background:${a.ok ? "var(--grn)" : (a.cat && ERROR_CATS[a.cat]?.color) || "#ccc"}"></i>`
          )
          .join("") || "<span class='tiny'>—</span>"
      }</div>
      <h4 class="mt">Деңгей тарихы</h4><div class="small">${
        s.levelHistory
          .map(h => `<div><span class="lvl ${h.level}">${h.level}</span> <span class="tiny">${fmtDate(h.ts)}</span> — ${esc(h.why)}</div>`)
          .join("") || "—"
      }</div></div>
  </div>
  <div class="grid g2 mt">
    <div class="card"><h3>🛟 Көмек ұсыныстары</h3>${recs
      .map(
        x =>
          `<div class="rec p${x.pr}"><b>${esc(x.t)}</b>${x.why ? `<div class="why">${esc(x.why)}</div>` : ""}<ul class="small">${x.a
            .map(a => `<li>${esc(a)}</li>`)
            .join("")}</ul></div>`
      )
      .join("")}</div>
    <div class="card"><h3>📌 Жеке тапсырма беру</h3>
      <p class="small muted">ЖИ ұсынысы: <b>${esc(sug.title)}</b> (${sug.level}, ${sug.obj}) — әлсіз тақырып пен ағымдағы деңгейге сәйкес.</p>
      <div class="field"><label>Тапсырма</label><select class="input" id="asTask">${TASKS.map(
        t => `<option value="${t.id}" ${t.id === sug.id ? "selected" : ""}>${t.level} · ${t.obj} · ${esc(t.title)}</option>`
      ).join("")}</select></div>
      <div class="field"><label>Оқушыға ескертпе (міндетті емес)</label><input class="input" id="asNote" placeholder="Мысалы: while циклінде i айнымалысына назар аудар"></div>
      <button class="btn pri" data-act="assign" data-code="${esc(s.code)}">Тағайындау</button>
      <p class="tiny">Тапсырма оқушы кабинетінде 📌 белгісімен көрінеді (осы құрылғыда кірсе). Басқа құрылғы үшін тапсырманы ауызша/хабарламамен беріңіз.</p>
      ${
        s.assigned.length
          ? `<h4 class="mt">Тағайындалғандар</h4>${s.assigned
              .map(a => `<div class="small">${a.done ? "✅" : "⏳"} ${esc(taskById[a.taskId]?.title)} <span class="tiny">${fmtDate(a.ts)}</span></div>`)
              .join("")}`
          : ""
      }
      <h4 class="mt">Мұғалім жазбасы</h4><textarea class="input" id="tNotes" rows="3" placeholder="Бақылау: не көмектесті, не кедергі болды…">${esc(
        s.notes || ""
      )}</textarea>
      <button class="btn sm mt" data-act="saveNotes" data-code="${esc(s.code)}">Сақтау</button></div>
  </div>
  <div class="card mt"><h3>📜 Соңғы әрекеттер</h3>${
    s.attempts.length
      ? `<div class="table-wrap"><table><thead><tr><th>Уақыты</th><th>Тапсырма</th><th>Нәтиже</th><th>Қате/түсініктеме</th><th>Уақыт</th><th>Кеңес</th><th>Код</th></tr></thead><tbody>
    ${s.attempts
      .slice(-30)
      .reverse()
      .map(
        (a, i) =>
          `<tr><td class="tiny">${fmtDate(a.ts)}</td><td><span class="lvl ${a.level}">${a.level}</span> ${esc(
            taskById[a.taskId]?.title
          )}</td><td>${a.ok ? "✅" : "❌"}</td><td class="small">${esc(
            a.msg || (a.ok ? "" : a.cat ? ERROR_CATS[a.cat]?.label : "")
          )}</td><td class="num">${a.time || 0} с</td><td class="num">${a.hints || 0}</td><td>${
            a.code
              ? `<button class="btn sm" data-act="showCode" data-code="${esc(s.code)}" data-i="${s.attempts.length - 1 - i}">көру</button>`
              : "—"
          }</td></tr>`
      )
      .join("")}</tbody></table></div>`
      : `<p class="muted">Әзірге әрекет жоқ.</p>`
  }</div>`;
}

/* ═══════════ МҰҒАЛІМ: Көмек қажет оқушылар ═══════════ */
function vHelp(V: HTMLElement) {
  const list = classFilter(Store.students());
  if (!Store.students().length) return emptyClass(V);
  const C = Analytics.classStats(list);
  const need = C.rs.filter(x => x.r.zone === "red" || x.r.zone === "yellow").sort((a, b) => b.r.score - a.r.score);
  const none = C.rs.filter(x => x.r.zone === "none");
  const G = Analytics.groups(list);
  const topErr = (Object.entries(C.errs) as [ErrorCategory, number][]).sort((a, b) => b[1] - a[1])[0];

  V.innerHTML = `
  <div class="row" style="margin-bottom:14px">${classSelect()}<span class="spacer"></span><button class="btn sm" data-act="printPage">🖨 Басып шығару</button></div>
  <div class="card"><h3>🔎 Үлгерімі төмен оқушыны анықтау критерийлері</h3>
    <div class="grid g3 small" style="gap:10px">
      <div>• Диагностика &lt; 50% <b>(+30)</b>, &lt; 70% (+15)</div><div>• Сәтті тексерулер &lt; 35% <b>(+25)</b>, &lt; 55% (+12)</div><div>• Қатарынан ≥ 3 сәтсіз әрекет <b>(+15)</b></div>
      <div>• A деңгейінде тұр (+10)</div><div>• ≥ 2 оқу мақсаты &lt; 40% (+10)</div><div>• 7 күннен астам белсенділік жоқ (+10)</div>
      <div>• Кеңеске тәуелділік ≥ 2/тапсырма (+8)</div><div>• Жиі шексіз цикл (+8)</div><div>• Оң динамика ≥ +20% <b>(−10)</b></div></div>
    <div class="legend mt"><span><span class="dot" style="background:var(--red)"></span>≥ 45 — жоғары қауіп</span><span><span class="dot" style="background:var(--yel)"></span>22–44 — назар керек</span><span><span class="dot" style="background:var(--grn)"></span>&lt; 22 — тұрақты</span></div></div>

  <h2 class="mt">Көмек қажет оқушылар (${need.length})</h2>
  ${
    need.length
      ? need
          .map(({ s, r }) => {
            const recs = Analytics.recommendations(s).slice(0, 2);
            const sug = Analytics.suggestTask(s);
            return `
    <div class="card" style="margin-bottom:14px"><div class="row"><div class="score ${Analytics.ZONE[r.zone].cls}">${r.score}</div><div><div class="row"><b style="font-size:17px">${esc(
              s.code
            )}</b><span class="tiny">${esc(s.cls || "")}</span>${s.level ? `<span class="lvl ${s.level}">${s.level}</span>` : ""}<span class="tag ${
              Analytics.ZONE[r.zone].cls
            }">${Analytics.ZONE[r.zone].label}</span></div><div class="small muted">${esc(r.reasons.join(" · "))}</div></div><span class="spacer"></span>
      <button class="btn sm" data-act="quickAssign" data-code="${esc(s.code)}" data-task="${sug.id}">📌 «${esc(
              sug.title
            )}» беру</button><button class="btn sm pri" data-act="openStudent" data-code="${esc(s.code)}">Профиль →</button></div>
      <div class="grid g2" style="gap:10px">${recs
        .map(
          x =>
            `<div class="rec p${x.pr}" style="margin:8px 0 0"><b>${esc(x.t)}</b>${
              x.why ? `<div class="why">${esc(x.why)}</div>` : ""
            }<ul class="small">${x.a
              .slice(0, 3)
              .map(a => `<li>${esc(a)}</li>`)
              .join("")}</ul></div>`
        )
        .join("")}</div></div>`;
          })
          .join("")
      : `<div class="card empty"><div class="big">🎉</div>Қазір қауіп аймағында оқушы жоқ.</div>`
  }
  ${
    none.length
      ? `<div class="banner warn">⚠️ <div><b>${none.length} оқушы әлі жұмыс бастамаған:</b> ${none
          .map(x => esc(x.s.code))
          .join(", ")}. Алдымен диагностикалық тест тапсыртыңыз.</div></div>`
      : ""
  }

  <div class="grid g2 mt">
    <div class="card"><h3>👥 Мақсатты мини-топтар</h3><p class="small muted">Көмек қажет оқушылар ең әлсіз оқу мақсаты бойынша топтастырылды — 8 минуттық мақсатты түсіндіру үшін.</p>
      ${
        Object.keys(G).length
          ? Object.entries(G)
              .map(
                ([k, arr]) =>
                  `<div class="rec"><b>${
                    k === "diag" ? "Деректер аз (диагностика керек)" : `${k} · ${esc(objByCode[k].short)}`
                  }</b> <span class="tag">${arr.length} оқушы</span><div class="small" style="margin:4px 0">${arr
                    .map(x => `<a href="#/student/${encodeURIComponent(x.s.code)}">${esc(x.s.code)}</a>`)
                    .join(", ")}</div><div class="small muted">${esc(
                    k === "diag" ? "12 сұрақтық диагностикалық тестті тапсырту." : Analytics.OBJ_RECS[k]
                  )}</div></div>`
              )
              .join("")
          : `<p class="muted">Топ құруға дерек жоқ.</p>`
      }</div>
    <div class="card"><h3>🏫 Сынып деңгейіндегі ұсыныстар</h3>
      ${
        topErr
          ? `<div class="rec p1"><b>${esc(Analytics.ERR_RECS[topErr[0]].t)}</b><div class="why">Сыныптағы басым қате: ${esc(
              ERROR_CATS[topErr[0]].label
            )} (${topErr[1]})</div><ul class="small">${Analytics.ERR_RECS[topErr[0]].a.map(a => `<li>${esc(a)}</li>`).join("")}</ul></div>`
          : ""
      }
      <div class="rec p2"><b>Жұптық оқыту (peer tutoring)</b><ul class="small"><li>C деңгейіндегі оқушыларды (${
        C.rs
          .filter(x => x.s.level === "C")
          .map(x => esc(x.s.code))
          .join(", ") || "—"
      }) A деңгейіндегі оқушыларға консультант ретінде бекіту.</li><li>Жұп бір компьютерде: біреуі жазады, екіншісі тексереді, 5 минут сайын ауысады.</li></ul></div>
      <div class="rec p3"><b>Үй тапсырмасы және ата-анамен байланыс</b><ul class="small"><li>Әр оқушыға тренажерден өз деңгейіндегі 2 тапсырма.</li><li>7 күннен астам белсенді емес оқушылардың ата-анасына хабарласу.</li></ul></div></div>
  </div>

  <div class="card mt"><h3>🗓 Үлгерімі төмен оқушылармен сабақ құрылымы (45 мин)</h3>
    <div class="table-wrap"><table><thead><tr><th>Кезең</th><th>Мин</th><th>Әрекет</th></tr></thead><tbody>
    ${[
      ["Ұйымдастыру және мақсат қою", 3, "Оқу мақсатын (мысалы, 8.3.2.1) және бағалау критерийлерін таныстыру."],
      ["Қызығушылықты ояту", 5, "Қатесі бар код үзіндісін бірге талдау: «Бағдарлама неге тоқтамайды?»"],
      [
        "Жеке траектория бойынша жұмыс",
        22,
        "Әр оқушы тренажерде өз деңгейіндегі (A/B/C) тапсырманы орындайды. 2 қате немесе 2 минуттан соң ЖИ-кеңес, 3 қатеден кейін деңгей төмендейді.",
      ],
      ["Мұғалімнің мақсатты көмегі", 8, "«Көмек қажет» тізіміндегі оқушылармен жеке/мини-топпен жұмыс; жеке тапсырма беру."],
      ["Рефлексия", 7, "«Бүгін қандай қатені түзеттім?» — қысқа жазбаша рефлексия."],
    ]
      .map(r => `<tr><td><b>${r[0]}</b></td><td class="num">${r[1]}</td><td style="white-space:normal">${r[2]}</td></tr>`)
      .join("")}</tbody></table></div></div>`;
  bindClassSelect();
}

/* ═══════════ МҰҒАЛІМ: Тапсырмалар банкі ═══════════ */
function vTasks(V: HTMLElement) {
  const all = Store.students();
  V.innerHTML = OBJECTIVES.map(
    o => `<div class="card" style="margin-bottom:16px"><h3><span class="tag pri">${o.code}</span> ${esc(o.title)}</h3>
    <div class="table-wrap"><table><thead><tr><th>Деңгей</th><th>Тапсырма</th><th>Тест</th><th>Тырысқан</th><th>Шешкен</th><th>Орт. әрекет</th><th></th></tr></thead><tbody>
    ${TASKS.filter(t => t.obj === o.code)
      .map(t => {
        const tried = all.filter(s => s.attempts.some(a => a.taskId === t.id));
        const solved = all.filter(s => s.attempts.some(a => a.taskId === t.id && a.ok));
        const att = all.reduce((n, s) => n + s.attempts.filter(a => a.taskId === t.id).length, 0);
        return `<tr><td><span class="lvl ${t.level}">${t.level}</span></td><td style="white-space:normal"><b>${esc(
          t.title
        )}</b><div class="tiny">${esc(t.prompt)}</div></td><td class="num">${t.tests.length}</td><td class="num">${tried.length}</td><td class="num">${
          solved.length
        }${tried.length ? ` (${Math.round((solved.length / tried.length) * 100)}%)` : ""}</td><td class="num">${
          tried.length ? (att / tried.length).toFixed(1) : "—"
        }</td><td><button class="btn sm" data-act="viewTask" data-id="${t.id}">Ашу</button></td></tr>`;
      })
      .join("")}</tbody></table></div></div>`
  ).join("");
}

/* ═══════════ МҰҒАЛІМ: ЖИ-талдаушы (чат) ═══════════ */
function teacherAnswer(q: string): string {
  const m = q.toLowerCase();
  const list = classFilter(Store.students());
  if (!list.length) return "Әзірге оқушы деректері жоқ. «Деректер» бөлімінен нәтижелерді импорттаңыз немесе демо-деректерді жүктеңіз.";
  const C = Analytics.classStats(list);
  const code = list.map(s => s.code).find(c => m.includes(c.toLowerCase()));
  if (code) {
    const s = Store.student(code)!;
    const recs = Analytics.recommendations(s);
    return `<b>${esc(code)} бойынша ЖИ-есеп</b><p>${esc(Analytics.aiReport(s))}</p><b>Ұсыныстар:</b><ul>${recs
      .slice(0, 3)
      .map(r => `<li><b>${esc(r.t)}</b>: ${esc(r.a[0])}</li>`)
      .join("")}</ul><p><a href="#/student/${encodeURIComponent(code)}">Толық профильді ашу →</a></p>`;
  }
  if (/(қауіп|төмен|нашар|көмек|артта|үлгерім|кім)/.test(m)) {
    const need = C.rs.filter(x => x.r.zone === "red" || x.r.zone === "yellow").sort((a, b) => b.r.score - a.r.score);
    if (!need.length) return "Қазір қауіп аймағында оқушы жоқ 👍";
    return `<b>Көмек қажет оқушылар (${need.length}):</b><ol>${need
      .map(
        x =>
          `<li><b>${esc(x.s.code)}</b> — ${x.r.score} балл (${esc(Analytics.ZONE[x.r.zone].label)}): ${esc(
            x.r.reasons.slice(0, 3).join(", ")
          )}</li>`
      )
      .join("")}</ol><p class="tip">Нақты оқушы туралы білу үшін оның кодын жазыңыз, мысалы «${esc(need[0].s.code)}».</p>`;
  }
  if (/(қате|error|қиындық)/.test(m)) {
    const e = (Object.entries(C.errs) as [ErrorCategory, number][]).sort((a, b) => b[1] - a[1]);
    if (!e.length) return "Қателер тіркелмеген.";
    return `<b>Сыныптағы қате түрлері:</b><ul>${e
      .map(([k, v]) => `<li>${esc(ERROR_CATS[k].label)}: <b>${v}</b></li>`)
      .join("")}</ul><b>Ең жиі қатеге қарсы ұсыныс (${esc(Analytics.ERR_RECS[e[0][0]].t)}):</b><ul>${Analytics.ERR_RECS[e[0][0]].a
      .map(a => `<li>${esc(a)}</li>`)
      .join("")}</ul>`;
  }
  if (/(мақсат|тақырып|меңгер|әлсіз)/.test(m)) {
    const w = Object.entries(C.objAvg)
      .filter(([, v]) => v != null)
      .sort((a, b) => (a[1] ?? 0) - (b[1] ?? 0))[0];
    return (
      `<b>Оқу мақсаттары бойынша орташа меңгеру:</b><ul>${OBJECTIVES.map(
        o => `<li>${o.code} «${esc(o.short)}»: <b>${pct(C.objAvg[o.code])}</b></li>`
      ).join("")}</ul>` + (w ? `<p>Ең әлсізі — <b>${w[0]}</b>. ${esc(Analytics.OBJ_RECS[w[0]])}</p>` : "")
    );
  }
  if (/(топ|группа|бөл)/.test(m)) {
    const G = Analytics.groups(list);
    return Object.keys(G).length
      ? `<b>Мақсатты мини-топтар:</b><ul>${Object.entries(G)
          .map(
            ([k, arr]) =>
              `<li><b>${k === "diag" ? "Диагностика керек" : k + " " + esc(objByCode[k].short)}</b>: ${arr
                .map(x => esc(x.s.code))
                .join(", ")}</li>`
          )
          .join("")}</ul>`
      : "Топ құруға қажетті қауіп аймағындағы оқушылар жоқ.";
  }
  if (/(сабақ|жоспар|ұйымдастыр)/.test(m)) {
    return `<b>Ұсынылатын сабақ құрылымы:</b><ol><li>Мақсат қою — 3 мин</li><li>Қатесі бар кодты бірге талдау — 5 мин</li><li>Тренажерде жеке траектория бойынша жұмыс — 22 мин</li><li>«Көмек қажет» оқушылармен мақсатты жұмыс — 8 мин</li><li>Рефлексия — 7 мин</li></ol><p>Толығырақ: <a href="#/help">Көмек қажет оқушылар</a> бөлімі.</p>`;
  }
  if (/(жалпы|қорытынды|сынып|статистика|шолу)/.test(m)) {
    const topErr = (Object.entries(C.errs) as [string, number][]).sort((a, b) => b[1] - a[1])[0];
    const weakObj = Object.entries(C.objAvg)
      .filter(([, v]) => v != null)
      .sort((a, b) => (a[1] ?? 0) - (b[1] ?? 0))[0];
    return `<b>Сынып бойынша қорытынды</b><p>${classSummary(C, topErr, weakObj)}</p><ul><li>Деңгейлер: A — ${C.levels.A}, B — ${
      C.levels.B
    }, C — ${C.levels.C}</li><li>Сәтті тексерулер: ${pct(C.success)}</li><li>Қауіп: ${C.red} жоғары, ${C.yellow} назарда, ${
      C.green
    } тұрақты</li></ul>`;
  }
  if (/(белсенді|кірмеген|жұмыс істемеген)/.test(m)) {
    const idle = C.rs.filter(x => x.r.zone === "none" || (x.r.M.lastTs && Date.now() - x.r.M.lastTs > 7 * 86400000));
    return idle.length
      ? `<b>Белсенді емес оқушылар:</b> ${idle.map(x => esc(x.s.code)).join(", ")}`
      : "Барлық оқушы соңғы аптада белсенді болған.";
  }
  const kb = AI.chat(q, {});
  return (
    kb +
    `<p class="tiny">Мұғалімге арналған сұрақтар: «кім көмекке мұқтаж?», «жиі қателер», «әлсіз тақырып», «мини-топтар», «сынып қорытындысы», «белсенді емес», немесе оқушы коды (мысалы, 8A-01).</p>`
  );
}

function vTeacherAI(V: HTMLElement) {
  if (!S.tchat.length) {
    S.tchat.push({
      me: false,
      html: `Сәлеметсіз бе! Мен — сынып деректерін талдайтын ЖИ-көмекшімін. Сұрақ қойыңыз немесе төмендегі батырмаларды басыңыз.<div class="chips">${[
        "Кім көмекке мұқтаж?",
        "Жиі қателер",
        "Әлсіз тақырып",
        "Мини-топтар",
        "Сынып қорытындысы",
        "Белсенді емес",
        "Сабақ жоспары",
      ]
        .map(k => `<span class="chip" data-ask="${esc(k)}">${esc(k)}</span>`)
        .join("")}</div>`,
    });
  }
  V.innerHTML = `<div class="row" style="margin-bottom:12px">${classSelect()}</div><div class="card chat"><div class="log" id="chatLog">${S.tchat
    .map(m => `<div class="msg ${m.me ? "me" : "bot"}">${m.html}</div>`)
    .join("")}</div>
    <form class="compose" id="chatForm"><input class="input" id="chatInput" placeholder="Мысалы: 8A-01 туралы айт / кім көмекке мұқтаж?" autocomplete="off"><button class="btn pri">Жіберу</button></form></div>`;
  bindClassSelect();
  const log = $("#chatLog")!;
  log.scrollTop = log.scrollHeight;
  const chatForm = $<HTMLFormElement>("#chatForm");
  const chatInput = $<HTMLInputElement>("#chatInput");
  if (chatForm && chatInput) {
    chatForm.onsubmit = e => {
      e.preventDefault();
      const q = chatInput.value.trim();
      if (!q) return;
      chatInput.value = "";
      const a = teacherAnswer(q);
      S.tchat.push({ me: true, html: esc(q) }, { me: false, html: a });
      log.insertAdjacentHTML("beforeend", `<div class="msg me">${esc(q)}</div><div class="msg bot">${a}</div>`);
      log.scrollTop = log.scrollHeight;
    };
  }
}

/* ═══════════ МҰҒАЛІМ: Деректер ═══════════ */
function vData(V: HTMLElement) {
  const n = Store.students().length;
  V.innerHTML = `<div class="grid g2">
    <div class="card"><h3>📥 Оқушы нәтижелерін импорттау</h3>
      <p class="small muted">Оқушылар «Нәтижені жіберу» бөлімінен жүктеген .json файлдарын таңдаңыз (бірнеше файлды бірден таңдауға болады). Бар оқушының деректері біріктіріледі, қайталанбайды.</p>
      <input type="file" id="impFile" accept=".json,application/json" multiple class="input">
      <h4 class="mt">немесе нәтиже кодын қойыңыз</h4>
      <textarea class="input share" id="impCode" placeholder="SB2:..."></textarea>
      <div class="row mt"><button class="btn pri" data-act="impCode">Кодты импорттау</button></div></div>
    <div class="card"><h3>📤 Экспорт</h3>
      <p class="small muted">Барлық деректер осы браузердің жадында сақталады (${n} оқушы). Резервтік көшірме жасап тұрыңыз.</p>
      <div class="row"><button class="btn" data-act="csv">⬇ Аналитика (Excel/CSV)</button><button class="btn" data-act="expAll">⬇ Толық резерв (JSON)</button></div>
      <h3 class="mt">🧪 Демо және тазалау</h3>
      <div class="row"><button class="btn" data-act="seed">Демо-деректерді жүктеу (8 оқушы)</button><button class="btn danger" data-act="delDemo">Демо оқушыларды жою</button><button class="btn danger" data-act="resetAll">Барлық деректерді жою</button></div>
      <h3 class="mt">🔐 Мұғалім аккаунты</h3>
      <p class="small">${Store.db.teacher ? `Логин: <b>${esc(Store.db.teacher.login)}</b>` : "Тіркелмеген (демо-режим)."}</p>
      <button class="btn sm" data-act="resetTeacher">Құпия сөзді қайта орнату</button></div>
  </div>
  <div class="card mt small"><h3>ℹ️ Деректер қалай сақталады?</h3>
    <p>Сайт серверсіз жұмыс істейді: барлық деректер браузердің <code class="k">localStorage</code> жадында сақталады, сыртқа ешқайда жіберілмейді (оқушылардың жеке деректері қорғалған). Оқушының аты-жөні емес, тек коды сақталады.</p>
    <ul style="padding-left:20px;list-style:disc"><li><b>Сынып бір компьютерде/кабинетте жұмыс істесе</b> — нәтижелер мұғалім панелінде бірден көрінеді.</li><li><b>Әр оқушы өз құрылғысында</b> — оқушы нәтиже файлын жібереді, мұғалім осы бетте импорттайды.</li></ul></div>`;

  const impFile = $<HTMLInputElement>("#impFile");
  if (impFile) {
    impFile.onchange = async () => {
      let total = 0;
      let bad = 0;
      for (const f of impFile.files || []) {
        try {
          total += Store.importPayload(JSON.parse(await f.text()));
        } catch {
          bad++;
        }
      }
      toast(`${total} оқушы деректері импортталды${bad ? `, ${bad} файл қате` : ""}`, bad ? "err" : "ok");
      impFile.value = "";
      render();
    };
  }
}

/* ═══════════ Жалпы әрекеттер ═══════════ */
const ACT: Record<string, (el: HTMLElement, ev?: Event, extra?: boolean) => void | Promise<void>> = {
  logout() {
    Store.setSession(null);
    S.chat = [];
    S.tchat = [];
    location.hash = "";
    render();
  },
  menu() {
    $("#side")?.classList.toggle("open");
  },
  demoTeacher() {
    if (!Store.students().some(s => s.seeded)) Analytics.seedDemo();
    Store.setSession({ role: "teacher", name: Store.db.teacher?.name || "Демо мұғалім", demo: true });
    go("overview");
  },
  openTask(el) {
    S.tr.taskId = el.dataset.id || null;
    S.tr.reset = true;
    go("trainer");
  },
  retake() {
    S.diagRetake = true;
    S.diagAnswers = {};
    render();
  },
  pickTask(el) {
    S.tr.taskId = el.dataset.id || null;
    S.tr.reset = true;
    render();
  },
  resetCode() {
    const st = me();
    const t = taskById[S.tr.taskId!];
    confirmModal("Кодты бастапқы күйіне қайтару керек пе?", () => {
      localStorage.removeItem(draftKey(st.code, t.id));
      const ta = $<HTMLTextAreaElement>("#code");
      if (ta) {
        ta.value = t.starter;
        ta.dispatchEvent(new Event("input"));
      }
    });
  },
  async runOnce() {
    const code = $<HTMLTextAreaElement>("#code")?.value || "";
    const stdin = $<HTMLTextAreaElement>("#stdin")?.value || "";
    if (!(await waitPython())) return;
    const con = $("#console")!;
    con.textContent = "▶ Орындалуда…";
    const r = await Runner.run(code, stdin);
    let txt = esc(r.out || "");
    if (r.etype) {
      const fake = { firstBad: { etype: r.etype, err: r.err, line: r.line, expected: "", got: r.out } };
      const ex = AI.explain(fake, code, taskById[S.tr.taskId!]);
      if (ex) txt += `\n<span class="e">⛔ ${esc(ex.title)}\n${esc(ex.why)}\n→ ${esc(ex.fix)}</span>`;
    }
    con.innerHTML = txt || "<span class='tiny'>(бағдарлама ештеңе шығармады)</span>";
  },
  async check() {
    if (S.tr.busy) return;
    const st = me();
    const task = taskById[S.tr.taskId!];
    const code = $<HTMLTextAreaElement>("#code")?.value || "";
    if (!code.trim()) {
      toast("Код жазылмаған", "err");
      return;
    }
    S.tr.busy = true;
    const btn = $<HTMLButtonElement>("#checkBtn");
    try {
      if (!(await waitPython(btn))) return;
      if (btn) btn.disabled = true;
      const con = $("#console");
      if (con) con.textContent = "⏳ Тесттер орындалуда…";
      const res = await Runner.check(task, code);
      S.tr.lastResult = res;
      const time = Math.round((Date.now() - S.tr.start) / 1000);
      const ex = res.passed ? null : AI.explain(res, code, task);
      st.attempts.push({
        taskId: task.id,
        obj: task.obj,
        level: task.level,
        ok: res.passed,
        cat: res.category,
        msg: ex ? ex.title : "",
        ts: Date.now(),
        time,
        hints: S.tr.hintStep,
        code: code.slice(0, 2000),
      });
      st.lastActive = Date.now();
      let levelMsg = "";
      if (res.passed) {
        st.assigned.forEach(a => {
          if (a.taskId === task.id && !a.done) {
            a.done = true;
            a.doneTs = Date.now();
          }
        });
        levelMsg = adaptUp(st);
      } else {
        S.tr.fails++;
        levelMsg = adaptDown(st, task);
      }
      Store.save();
      showResult(res, task);
      S.tr.feedback = feedbackHtml(res, ex, task);
      const fbEl = $("#aiFeedback");
      if (fbEl) fbEl.innerHTML = S.tr.feedback;
      if (res.passed) {
        const nt = nextTask(st);
        nudge(
          `🎉 <b>Керемет! Барлық тест өтті.</b> ${levelMsg} ${
            nt
              ? `<div style="margin-top:8px"><button class="btn sm pri" data-act="openTask" data-id="${nt.task.id}">Келесі: ${esc(
                  nt.task.title
                )} →</button></div>`
              : ""
          }`,
          "ok"
        );
      } else if (levelMsg) {
        nudge(levelMsg, "warn");
      } else if (S.tr.fails >= 2 && S.tr.hintStep === 0) {
        nudge("🤖 Екі рет қатарынан болмады. ЖИ-кеңес автоматты түрде ашылды — оны оқып көр.", "info");
        ACT.hint(document.body, undefined, true);
      } else if (S.tr.fails >= 2) {
        nudge(`Әрекет: ${S.tr.fails}. Келесі кеңесті ашуға болады.`, "info", S.tr.hintStep < 3);
      }
      const item = $(`.titem[data-id="${task.id}"] .st`);
      if (item) item.textContent = st.attempts.some(a => a.taskId === task.id && a.ok) ? "✅" : "🟡";
    } finally {
      S.tr.busy = false;
      if (btn) btn.disabled = false;
    }
  },
  hint(_el, _ev, auto) {
    const task = taskById[S.tr.taskId!];
    if (S.tr.hintStep >= 3 && !auto) {
      toast("Барлық 3 кеңес ашылды. ЖИ-көмекшіге нақты сұрақ қойып көр.");
    }
    const step = Math.min(2, S.tr.hintStep);
    const h = AI.hint(task, step, $<HTMLTextAreaElement>("#code")?.value || "");
    if (S.tr.hintStep < 3) recordHint(task);
    const prev = auto ? (S.tr.feedback || "") + "<hr style='border:0;border-top:1px solid #c7d2fe;margin:10px 0'>" : "";
    S.tr.feedback =
      prev +
      `<b>💡 ${esc(h.title)}</b><pre class="code">${esc(h.text)}</pre>` +
      (h.issues.length ? `<p class="small"><b>Кодыңда байқағаным:</b></p><ul class="small">${h.issues.map(i => `<li>${esc(i.text)}</li>`).join("")}</ul>` : "") +
      (S.tr.hintStep < 3 ? `<p class="tip">Қажет болса, келесі кеңесті аш (${S.tr.hintStep}/3).</p>` : "");
    const fbEl = $("#aiFeedback");
    if (fbEl) fbEl.innerHTML = S.tr.feedback;
    $(".ai-box")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  },
  dlSelf() {
    const st = me();
    downloadFile(`smart-bakylau-${st.code}-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(Store.exportStudent(st.code)));
    toast("Файл жүктелді", "ok");
  },
  async copyShare() {
    const t = $<HTMLTextAreaElement>("#shareCode");
    if (!t) return;
    try {
      await navigator.clipboard.writeText(t.value);
    } catch {
      t.select();
      document.execCommand("copy");
    }
    toast("Код көшірілді", "ok");
  },
  seed() {
    Analytics.seedDemo();
    toast("8 оқушының демо-деректері жүктелді", "ok");
    render();
  },
  openStudent(el) {
    go("student/" + encodeURIComponent(el.dataset.code || ""));
  },
  csv() {
    downloadFile(
      `smart-bakylau-analitika-${new Date().toISOString().slice(0, 10)}.csv`,
      Analytics.toCSV(classFilter(Store.students())),
      "text/csv"
    );
    toast("CSV файлы жүктелді (Excel-де ашылады)", "ok");
  },
  printPage() {
    window.print();
  },
  sortBy(el) {
    const k = el.dataset.k || "score";
    S.sort = { key: k, dir: S.sort.key === k ? -S.sort.dir : -1 };
    render();
  },
  assign(el) {
    const s = Store.student(el.dataset.code || "");
    if (!s) return;
    s.assigned.push({
      taskId: $<HTMLSelectElement>("#asTask")?.value || TASKS[0].id,
      note: $<HTMLInputElement>("#asNote")?.value.trim() || "",
      ts: Date.now(),
      done: false,
    });
    Store.save();
    toast("Тапсырма тағайындалды", "ok");
    render();
  },
  saveNotes(el) {
    const s = Store.student(el.dataset.code || "");
    if (!s) return;
    s.notes = $<HTMLTextAreaElement>("#tNotes")?.value || "";
    Store.save();
    toast("Сақталды", "ok");
  },
  dlStudent(el) {
    const code = el.dataset.code || "";
    downloadFile(`smart-bakylau-${code}.json`, JSON.stringify(Store.exportStudent(code)));
  },
  delStudent(el) {
    const code = el.dataset.code || "";
    confirmModal(
      `${code} оқушысының барлық деректерін жою керек пе?`,
      () => {
        Store.removeStudent(code);
        toast("Жойылды");
        go("students");
      },
      true
    );
  },
  showCode(el) {
    const s = Store.student(el.dataset.code || "");
    if (!s) return;
    const a = s.attempts[+(el.dataset.i || 0)];
    if (!a || !a.code) return;
    const t = taskById[a.taskId];
    const issues = AI.analyze(a.code, t);
    modal(`<h3>${esc(t.title)} · ${a.ok ? "✅ сәтті" : "❌ " + esc(a.msg || "")}</h3><div class="tiny">${fmtDate(a.ts)} · ${
      a.time
    } сек · кеңес: ${a.hints}</div>
      <pre class="console" style="color:#e2e8f0">${esc(a.code)}</pre>
      ${issues.length ? `<h4 class="mt">ЖИ-талдау</h4><ul class="small" style="padding-left:20px;list-style:disc">${issues.map(i => `<li>${esc(i.text)}</li>`).join("")}</ul>` : ""}
      <details class="mt"><summary class="small" style="cursor:pointer">Эталон шешім</summary><pre class="console" style="color:#e2e8f0">${esc(
        t.solution
      )}</pre></details>`);
  },
  quickAssign(el) {
    const s = Store.student(el.dataset.code || "");
    if (!s) return;
    s.assigned.push({
      taskId: el.dataset.task || TASKS[0].id,
      note: "Мұғалімнің жеке тапсырмасы",
      ts: Date.now(),
      done: false,
    });
    Store.save();
    toast(`${s.code}: тапсырма тағайындалды`, "ok");
  },
  viewTask(el) {
    const t = taskById[el.dataset.id || ""];
    if (!t) return;
    modal(`<h3><span class="lvl ${t.level}">${t.level}</span> ${esc(t.title)}</h3><p>${esc(t.prompt)}</p>
      <h4>Бастапқы код</h4><pre class="console" style="color:#e2e8f0">${esc(t.starter)}</pre>
      <h4>Эталон шешім</h4><pre class="console" style="color:#e2e8f0">${esc(t.solution)}</pre>
      <h4>Тесттер</h4>${t.tests
        .map(x => `<div class="small">• ${esc(x[2])}: <code class="k">${esc(x[0]).replace(/\n/g, " ⏎ ")}</code> → <code class="k">${esc(x[1]).replace(/\n/g, " ⏎ ")}</code></div>`)
        .join("")}
      <h4 class="mt">ЖИ-кеңестер</h4>${t.hints
        .map((h, i) => `<div class="small"><b>${i + 1}.</b> <pre style="display:inline;white-space:pre-wrap">${esc(h)}</pre></div>`)
        .join("")}`);
  },
  impCode() {
    const ta = $<HTMLTextAreaElement>("#impCode");
    if (!ta) return;
    try {
      const n = Store.importPayload(decodeShare(ta.value));
      toast(`${n} оқушы импортталды`, "ok");
      ta.value = "";
      render();
    } catch (e) {
      toast("Код қате: " + (e as Error).message, "err");
    }
  },
  expAll() {
    downloadFile(`smart-bakylau-rezerv-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(Store.exportAll()));
  },
  delDemo() {
    Store.students()
      .filter(s => s.seeded)
      .forEach(s => Store.removeStudent(s.code));
    toast("Демо оқушылар жойылды");
    render();
  },
  resetAll() {
    confirmModal(
      "Барлық оқушы деректері жойылады. Алдымен резерв жасадыңыз ба? Жалғастыру керек пе?",
      () => {
        Store.resetAll(true);
        toast("Деректер жойылды");
        render();
      },
      true
    );
  },
  resetTeacher() {
    confirmModal("Мұғалім аккаунты жойылып, кіру бетінде қайта тіркелу ұсынылады. Оқушы деректері сақталады.", () => {
      Store.db.teacher = null;
      Store.save();
      ACT.logout(document.body);
    });
  },
};

export function initSmartApp(): () => void {
  const onHash = () => render();
  const onClick = (e: MouseEvent) => {
    const target = e.target as HTMLElement;
    const el = target.closest<HTMLElement>("[data-act]");
    if (el && el.dataset.act && ACT[el.dataset.act]) {
      e.preventDefault();
      ACT[el.dataset.act](el, e);
      return;
    }
    const chip = target.closest<HTMLElement>("[data-ask]");
    if (chip && chip.dataset.ask) {
      const inp = $<HTMLInputElement>("#chatInput") || $<HTMLInputElement>("#miniInput");
      if (inp) {
        inp.value = chip.dataset.ask;
        inp.form?.requestSubmit();
      }
    }
    if (target.closest(".nav a")) $("#side")?.classList.remove("open");
  };

  window.addEventListener("hashchange", onHash);
  document.addEventListener("click", onClick);
  render();

  return () => {
    window.removeEventListener("hashchange", onHash);
    document.removeEventListener("click", onClick);
    if (nudgeTimer) {
      clearInterval(nudgeTimer);
      nudgeTimer = null;
    }
    if (pyStatUnsub) {
      pyStatUnsub();
      pyStatUnsub = null;
    }
  };
}
