const SUPABASE_URL = "https://kotkqccmpvzcpiqvyaip.supabase.co";
const SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtvdGtxY2NtcHZ6Y3BpcXZ5YWlwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzc0NjIxOTQsImV4cCI6MjA5MzAzODE5NH0.buztSq6xY3tRU4E_0NTlJL7TJwQPTaEOooqBwAvJa9w";
const rtcConfig = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] };
const GENERAL_CHAT_ID = "11111111-1111-1111-1111-111111111111";

const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const ui = {
  authScreen: document.getElementById("authScreen"),
  chatScreen: document.getElementById("chatScreen"),
  loginForm: document.getElementById("loginForm"),
  loginInput: document.getElementById("loginInput"),
  passwordInput: document.getElementById("passwordInput"),
  registerBtn: document.getElementById("registerBtn"),
  openSidebarBtn: document.getElementById("openSidebarBtn"),
  sidebar: document.getElementById("sidebar"),
  chatList: document.getElementById("chatList"),
  searchInput: document.getElementById("searchInput"),
  chatHeader: document.getElementById("chatHeader"),
  messages: document.getElementById("messages"),
  sendForm: document.getElementById("sendForm"),
  pickPhotoBtn: document.getElementById("pickPhotoBtn"),
  photoInput: document.getElementById("photoInput"),
  messageInput: document.getElementById("messageInput"),
  logoutBtn: document.getElementById("logoutBtn"),
  voiceCallBtn: document.getElementById("voiceCallBtn"),
  videoCallBtn: document.getElementById("videoCallBtn"),
  callModal: document.getElementById("callModal"),
  callTitle: document.getElementById("callTitle"),
  callText: document.getElementById("callText"),
  endCallBtn: document.getElementById("endCallBtn")
};

const state = {
  user: null,
  chats: [],
  currentChatId: null,
  messages: [],
  profileName: "Гость",
  chatSub: null,
  localStream: null,
  peer: null,
  callId: null,
  pendingSignals: []
};

init();

async function init() {
  bindEvents();
  const { data } = await supabase.auth.getSession();
  if (!data.session) return showAuth();
  await bootUser(data.session.user);
}

function bindEvents() {
  ui.loginForm.addEventListener("submit", onLogin);
  ui.registerBtn.addEventListener("click", onRegister);
  ui.openSidebarBtn.addEventListener("click", () => ui.sidebar.classList.toggle("open"));
  ui.searchInput.addEventListener("input", renderChatList);
  ui.sendForm.addEventListener("submit", onSendMessage);
  ui.pickPhotoBtn.addEventListener("click", () => ui.photoInput.click());
  ui.photoInput.addEventListener("change", onPhotoSelected);
  ui.voiceCallBtn.addEventListener("click", startVoiceCall);
  ui.videoCallBtn.addEventListener("click", () => alert("Пока только голосовые звонки"));
  ui.endCallBtn.addEventListener("click", endCall);
  ui.logoutBtn.addEventListener("click", onLogout);

  document.addEventListener("click", (event) => {
    const clickInsideSidebar = ui.sidebar.contains(event.target);
    const clickMenuBtn = ui.openSidebarBtn.contains(event.target);
    if (!clickInsideSidebar && !clickMenuBtn) ui.sidebar.classList.remove("open");
  });

  supabase.auth.onAuthStateChange(async (_event, session) => {
    if (!session) {
      cleanupRealtime();
      showAuth();
      return;
    }
    await bootUser(session.user);
  });
}

async function onRegister() {
  const email = ui.loginInput.value.trim();
  const password = ui.passwordInput.value.trim();
  if (!email || !password) return alert("Введи email и пароль");

  const { data, error } = await supabase.auth.signUp({ email, password });
  if (error) return alert(error.message);
  if (data.user) alert("Аккаунт создан. Теперь нажми Войти.");
}

async function onLogin(event) {
  event.preventDefault();
  const email = ui.loginInput.value.trim();
  const password = ui.passwordInput.value.trim();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return alert(error.message);
  await bootUser(data.user);
}

async function onLogout() {
  endCall();
  cleanupRealtime();
  await supabase.auth.signOut();
  showAuth();
}

function showAuth() {
  ui.authScreen.classList.remove("hidden");
  ui.chatScreen.classList.add("hidden");
}

function showChats() {
  ui.authScreen.classList.add("hidden");
  ui.chatScreen.classList.remove("hidden");
}

async function bootUser(user) {
  state.user = user;
  await ensureProfile();
  await ensureGeneralChat();
  await loadChats();
  showChats();
}

async function ensureProfile() {
  const username = (state.user.email || "user").split("@")[0];
  const { error } = await supabase.from("profiles").upsert({
    id: state.user.id,
    username
  });
  if (error && !String(error.message).includes("duplicate")) console.error(error);
  state.profileName = username;
}

async function ensureGeneralChat() {
  await supabase.from("chats").insert({
    id: GENERAL_CHAT_ID,
    title: "Общий чат",
    is_group: true,
    created_by: state.user.id
  });

  const { error: memberErr } = await supabase.from("chat_members").upsert({
    chat_id: GENERAL_CHAT_ID,
    user_id: state.user.id
  });
  if (memberErr && !String(memberErr.message).includes("duplicate")) console.error(memberErr);
}

async function loadChats() {
  const { data, error } = await supabase
    .from("chat_members")
    .select("chat_id,chats(id,title)")
    .eq("user_id", state.user.id);
  if (error) {
    alert("Ошибка загрузки чатов");
    return;
  }

  state.chats = (data || [])
    .map((row) => ({ id: row.chats?.id || row.chat_id, name: row.chats?.title || "Чат" }))
    .filter((chat) => chat.id);

  if (!state.currentChatId && state.chats.length) {
    state.currentChatId = state.chats[0].id;
  }
  renderChatList();
  await loadMessages(state.currentChatId);
}

function renderChatList() {
  const search = ui.searchInput.value.trim().toLowerCase();
  const chats = state.chats.filter((chat) => chat.name.toLowerCase().includes(search));
  ui.chatList.innerHTML = "";

  chats.forEach((chat) => {
    const li = document.createElement("li");
    const button = document.createElement("button");
    const last = state.currentChatId === chat.id ? state.messages.at(-1) : null;
    button.innerHTML = `<strong>${escapeHtml(chat.name)}</strong><small>${previewMessage(last)}</small>`;
    button.addEventListener("click", async () => {
      state.currentChatId = chat.id;
      ui.sidebar.classList.remove("open");
      await loadMessages(chat.id);
    });
    li.appendChild(button);
    ui.chatList.appendChild(li);
  });
}

async function loadMessages(chatId) {
  if (!chatId) return;
  cleanupRealtime();

  const chat = state.chats.find((c) => c.id === chatId);
  ui.chatHeader.textContent = chat?.name || "Выберите чат";

  const { data, error } = await supabase
    .from("messages")
    .select("*")
    .eq("chat_id", chatId)
    .order("created_at", { ascending: true })
    .limit(300);
  if (error) {
    console.error(error);
    return;
  }

  state.messages = data || [];
  renderMessages();
  subscribeChat(chatId);
}

function subscribeChat(chatId) {
  state.chatSub = supabase
    .channel(`chat:${chatId}`)
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "messages", filter: `chat_id=eq.${chatId}` },
      async (payload) => {
        const msg = payload.new;
        state.messages.push(msg);
        renderMessages();
        if (msg.kind === "webrtc" && msg.sender_id !== state.user.id) {
          await handleSignalMessage(msg);
        }
      }
    )
    .subscribe();
}

function cleanupRealtime() {
  if (state.chatSub) {
    supabase.removeChannel(state.chatSub);
    state.chatSub = null;
  }
}

function renderMessages() {
  ui.messages.innerHTML = "";
  state.messages
    .filter((m) => m.kind !== "webrtc")
    .forEach((message) => {
      const div = document.createElement("div");
      div.className = `message ${getMessageClass(message)}`;

      if (message.kind === "photo" && message.media_url) {
        const img = document.createElement("img");
        img.src = message.media_url;
        img.alt = "Фото";
        div.appendChild(img);
      }

      if (message.body) {
        const text = document.createElement("div");
        text.textContent = message.body;
        div.appendChild(text);
      }

      ui.messages.appendChild(div);
    });
  ui.messages.scrollTop = ui.messages.scrollHeight;
}

async function onSendMessage(event) {
  event.preventDefault();
  const text = ui.messageInput.value.trim();
  if (!text || !state.currentChatId) return;
  ui.messageInput.value = "";
  await supabase.from("messages").insert({
    chat_id: state.currentChatId,
    sender_id: state.user.id,
    kind: "text",
    body: text
  });
}

async function onPhotoSelected() {
  const file = ui.photoInput.files?.[0];
  ui.photoInput.value = "";
  if (!file || !state.currentChatId) return;
  if (!file.type.startsWith("image/")) return alert("Можно отправлять только изображения");

  const ext = file.name.split(".").pop() || "jpg";
  const path = `${state.user.id}/${Date.now()}.${ext}`;
  const { error: uploadError } = await supabase.storage.from("chat-media").upload(path, file);
  if (uploadError) return alert(uploadError.message);

  const { data } = supabase.storage.from("chat-media").getPublicUrl(path);
  await supabase.from("messages").insert({
    chat_id: state.currentChatId,
    sender_id: state.user.id,
    kind: "photo",
    body: "Фото",
    media_url: data.publicUrl
  });
}

async function startVoiceCall() {
  if (!state.currentChatId) return alert("Сначала выбери чат");
  if (state.peer) return;

  try {
    state.localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    state.callId = crypto.randomUUID();
    openCallModal("Голосовой звонок", "Создаем комнату и ждем ответ...");
    await createPeer();
    const offer = await state.peer.createOffer();
    await state.peer.setLocalDescription(offer);
    await sendSignal({ signalType: "offer", sdp: offer });
  } catch (error) {
    console.error(error);
    alert("Не удалось получить доступ к микрофону");
    endCall();
  }
}

async function handleSignalMessage(message) {
  const payload = message.meta || {};
  if (payload.to && payload.to !== state.user.id) return;
  if (!payload.signalType) return;

  if (payload.signalType === "offer") {
    if (!state.localStream) {
      state.localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    }
    if (!state.callId) state.callId = payload.callId || crypto.randomUUID();
    openCallModal("Входящий звонок", "Подключение к собеседнику...");
    await createPeer();
    await state.peer.setRemoteDescription(new RTCSessionDescription(payload.sdp));
    const answer = await state.peer.createAnswer();
    await state.peer.setLocalDescription(answer);
    await sendSignal({
      signalType: "answer",
      to: message.sender_id,
      callId: payload.callId,
      sdp: answer
    });
    return;
  }

  if (!state.peer) {
    state.pendingSignals.push(message);
    return;
  }

  if (payload.signalType === "answer" && payload.sdp) {
    await state.peer.setRemoteDescription(new RTCSessionDescription(payload.sdp));
    ui.callText.textContent = "Связь установлена";
  }

  if (payload.signalType === "candidate" && payload.candidate) {
    try {
      await state.peer.addIceCandidate(new RTCIceCandidate(payload.candidate));
    } catch (_) {}
  }

  if (payload.signalType === "hangup") {
    endCall(false);
  }
}

async function createPeer() {
  if (state.peer) return;
  state.peer = new RTCPeerConnection(rtcConfig);
  state.localStream.getTracks().forEach((track) => state.peer.addTrack(track, state.localStream));

  state.peer.onicecandidate = async (event) => {
    if (!event.candidate) return;
    await sendSignal({ signalType: "candidate", candidate: event.candidate });
  };

  state.peer.ontrack = (event) => {
    let audio = document.getElementById("remoteAudio");
    if (!audio) {
      audio = document.createElement("audio");
      audio.id = "remoteAudio";
      audio.autoplay = true;
      document.body.appendChild(audio);
    }
    audio.srcObject = event.streams[0];
    ui.callText.textContent = "Голосовой звонок активен";
  };

  state.peer.onconnectionstatechange = () => {
    if (state.peer.connectionState === "failed") {
      ui.callText.textContent = "Ошибка соединения";
    }
  };
  await flushPendingSignals();
}

async function flushPendingSignals() {
  const queue = [...state.pendingSignals];
  state.pendingSignals = [];
  for (const msg of queue) {
    await handleSignalMessage(msg);
  }
}

async function sendSignal(payload) {
  await supabase.from("messages").insert({
    chat_id: state.currentChatId,
    sender_id: state.user.id,
    kind: "webrtc",
    body: null,
    meta: {
      callId: state.callId,
      from: state.user.id,
      ...payload
    }
  });
}

function openCallModal(title, text) {
  ui.callTitle.textContent = title;
  ui.callText.textContent = text;
  ui.callModal.classList.remove("hidden");
}

function endCall(notifyRemote = true) {
  if (notifyRemote && state.currentChatId && state.user) {
    sendSignal({ signalType: "hangup" }).catch(() => {});
  }
  if (state.peer) {
    state.peer.close();
    state.peer = null;
  }
  if (state.localStream) {
    state.localStream.getTracks().forEach((track) => track.stop());
    state.localStream = null;
  }
  state.callId = null;
  state.pendingSignals = [];
  ui.callModal.classList.add("hidden");
}

function getMessageClass(message) {
  if (message.kind === "system") return "system";
  return message.sender_id === state.user?.id ? "me" : "friend";
}

function previewMessage(message) {
  if (!message) return "";
  if (message.kind === "photo") return "Фото";
  if (message.kind === "system") return "Системное сообщение";
  return escapeHtml(message.body || "");
}

function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
