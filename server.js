const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const PORT = Number(process.env.PORT || 4180);
const HOST = process.env.HOST || "0.0.0.0";
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, "data.json");
const PUBLIC_DIR = __dirname;

const seedData = {
  users: [
    { id: "admin", account: "admin", name: "管理员", pin: "0000", role: "admin", active: true },
    { id: "u1", account: "nurse01", name: "护理员一", pin: "1111", role: "caregiver", active: true },
    { id: "u2", account: "nurse02", name: "护理员二", pin: "2222", role: "caregiver", active: true },
    { id: "u3", account: "nurse03", name: "护理员三", pin: "3333", role: "caregiver", active: true },
    { id: "u4", account: "nurse04", name: "护理员四", pin: "4444", role: "caregiver", active: true }
  ],
  shifts: [],
  swaps: [],
  repayments: []
};

const sessions = new Map();

function ensureDataFile() {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, JSON.stringify(seedData, null, 2));
  }
}

function readData() {
  ensureDataFile();
  const loaded = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
  return {
    ...seedData,
    ...loaded,
    users: seedData.users.map((seedUser) => ({
      ...seedUser,
      ...(loaded.users || []).find((user) => user.id === seedUser.id)
    }))
  };
}

function writeData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

function publicUser(user) {
  const { pin, ...safeUser } = user;
  return safeUser;
}

function visibleState(data, user) {
  const isAdmin = user.role === "admin";
  return {
    users: data.users.map(publicUser),
    shifts: isAdmin ? data.shifts : data.shifts.filter((shift) => shift.userId === user.id),
    swaps: isAdmin
      ? data.swaps
      : data.swaps.filter((swap) => swap.originalUserId === user.id || swap.coverUserId === user.id),
    repayments: isAdmin
      ? data.repayments
      : data.repayments.filter((repay) => repay.debtorUserId === user.id || repay.creditorUserId === user.id)
  };
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(payload));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1_000_000) req.destroy();
    });
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (error) {
        reject(error);
      }
    });
  });
}

function authUser(req) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const userId = sessions.get(token);
  if (!userId) return null;
  return readData().users.find((user) => user.id === userId && user.active) || null;
}

function canActFor(actor, userId) {
  return actor.role === "admin" || actor.id === userId;
}

async function handleApi(req, res) {
  try {
    if (req.method === "POST" && req.url === "/api/login") {
      const body = await readJson(req);
      const account = String(body.account || "").trim().toLowerCase();
      const pin = String(body.pin || "");
      const data = readData();
      const user = data.users.find((item) => item.active && item.account.toLowerCase() === account && item.pin === pin);
      if (!user) return sendJson(res, 401, { error: "账号或 PIN 码不正确" });

      const token = crypto.randomUUID();
      sessions.set(token, user.id);
      return sendJson(res, 200, {
        token,
        userId: user.id,
        state: visibleState(data, user)
      });
    }

    const actor = authUser(req);
    if (!actor) return sendJson(res, 401, { error: "请重新登录" });

    if (req.method === "GET" && req.url === "/api/state") {
      return sendJson(res, 200, {
        userId: actor.id,
        state: visibleState(readData(), actor)
      });
    }

    if (req.method === "POST" && req.url === "/api/logout") {
      const token = (req.headers.authorization || "").replace("Bearer ", "");
      sessions.delete(token);
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === "POST" && req.url === "/api/clock") {
      const body = await readJson(req);
      const userId = String(body.userId || "");
      const action = String(body.action || "");
      if (!canActFor(actor, userId)) return sendJson(res, 403, { error: "没有权限操作这个账号" });

      const data = readData();
      const active = data.shifts.find((shift) => shift.userId === userId && !shift.end);
      if (action === "clock-in") {
        if (active) return sendJson(res, 409, { error: "这个人已经在上班中" });
        data.shifts.push({
          id: crypto.randomUUID(),
          userId,
          start: new Date().toISOString(),
          end: null,
          createdBy: actor.id
        });
      } else if (action === "clock-out") {
        if (!active) return sendJson(res, 409, { error: "没有进行中的班次" });
        active.end = new Date().toISOString();
      } else {
        return sendJson(res, 400, { error: "未知打卡操作" });
      }
      writeData(data);
      return sendJson(res, 200, { state: visibleState(data, actor) });
    }

    if (req.method === "POST" && req.url === "/api/swaps") {
      const body = await readJson(req);
      if (!canActFor(actor, body.originalUserId) && !canActFor(actor, body.coverUserId)) {
        return sendJson(res, 403, { error: "没有权限登记这条替班" });
      }
      if (body.originalUserId === body.coverUserId) return sendJson(res, 400, { error: "原班和替班不能是同一人" });
      if (new Date(body.end) <= new Date(body.start)) return sendJson(res, 400, { error: "结束时间必须晚于开始时间" });

      const data = readData();
      data.swaps.push({
        id: crypto.randomUUID(),
        originalUserId: String(body.originalUserId),
        coverUserId: String(body.coverUserId),
        start: String(body.start),
        end: String(body.end),
        needsRepay: Boolean(body.needsRepay),
        repaid: false,
        note: String(body.note || "").trim(),
        createdBy: actor.id
      });
      writeData(data);
      return sendJson(res, 200, { state: visibleState(data, actor) });
    }

    if (req.method === "POST" && req.url === "/api/repayments") {
      const body = await readJson(req);
      if (!canActFor(actor, body.debtorUserId) && !canActFor(actor, body.creditorUserId)) {
        return sendJson(res, 403, { error: "没有权限登记这条还班" });
      }
      if (body.debtorUserId === body.creditorUserId) return sendJson(res, 400, { error: "还班双方不能是同一人" });

      const data = readData();
      data.repayments.push({
        id: crypto.randomUUID(),
        debtorUserId: String(body.debtorUserId),
        creditorUserId: String(body.creditorUserId),
        date: String(body.date),
        hours: Number(body.hours),
        completed: Boolean(body.completed),
        note: String(body.note || "").trim(),
        createdBy: actor.id
      });
      writeData(data);
      return sendJson(res, 200, { state: visibleState(data, actor) });
    }

    sendJson(res, 404, { error: "接口不存在" });
  } catch (error) {
    sendJson(res, 500, { error: error.message || "服务器错误" });
  }
}

function serveStatic(req, res) {
  const urlPath = decodeURIComponent(new URL(req.url, `http://${req.headers.host}`).pathname);
  const filePath = path.normalize(path.join(PUBLIC_DIR, urlPath === "/" ? "index.html" : urlPath));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.readFile(filePath, (error, content) => {
    if (error) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    const ext = path.extname(filePath);
    const types = {
      ".html": "text/html; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".js": "application/javascript; charset=utf-8",
      ".svg": "image/svg+xml",
      ".webmanifest": "application/manifest+json; charset=utf-8"
    };
    res.writeHead(200, { "Content-Type": types[ext] || "application/octet-stream" });
    res.end(content);
  });
}

const server = http.createServer((req, res) => {
  if (req.url.startsWith("/api/")) {
    handleApi(req, res);
    return;
  }
  serveStatic(req, res);
});

server.listen(PORT, HOST, () => {
  console.log(`护班打卡服务器已启动: http://${HOST}:${PORT}`);
});
