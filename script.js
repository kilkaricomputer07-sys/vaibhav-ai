
const userInput = document.getElementById("userInput");
const sendBtn = document.getElementById("sendBtn");
const uploadBtn = document.getElementById("uploadBtn");
const imageUpload = document.getElementById("imageUpload");

const chatArea = document.getElementById("chatArea");
const messages = document.getElementById("messages");
const welcomeScreen = document.getElementById("welcomeScreen");
const newChatBtn = document.getElementById("newChat");
const chatHistory = document.getElementById("chatHistory");
const menuBtn = document.getElementById("menuBtn");
const sidebar = document.getElementById("sidebar");
const shareBtn = document.getElementById("shareBtn");

const MAX_IMAGE_SIZE = 20 * 1024 * 1024;

let chats = [];
let currentChat = null;
let isLoading = false;
let isLoggedIn = false;
let selectedImage = null;


// ================================
// DATABASE - SAVE CHAT HISTORY
// ================================

async function saveChats() {
    if (!isLoggedIn || !currentChat) return;

    try {
        const response = await fetch("/api/chats", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            credentials: "same-origin",
            body: JSON.stringify({
                id: String(currentChat.id),
                chat_id: String(currentChat.id),
                title: currentChat.title,
                messages: currentChat.messages
            })
        });

        if (!response.ok) {
            console.error("Chat save failed:", response.status);
        }

    } catch (error) {
        console.error("Database save error:", error);
    }
}


// ================================
// DATABASE - LOAD CHAT HISTORY
// ================================

async function loadChats() {
    try {
        const response = await fetch("/api/chats", {
            method: "GET",
            credentials: "same-origin"
        });

        if (!response.ok) {
            throw new Error("Chat history load failed");
        }

        const data = await response.json();

        chats = Array.isArray(data)
            ? data
            : (data.chats || []);

        chats = chats.map(chat => ({
            id: chat.id || chat.chat_id,
            title: chat.title || "New Chat",
            messages: Array.isArray(chat.messages)
                ? chat.messages
                : []
        }));

        currentChat = chats.length > 0 ? chats[0] : null;

        renderHistory();

        if (currentChat) {
            showChat(currentChat);
        } else {
            createNewChat();
        }

    } catch (error) {
        console.error("Load chats error:", error);
        chats = [];
        currentChat = null;
        createNewChat();
    }
}


// ================================
// MARKDOWN FORMATTER
// ================================

function escapeHTML(text) {
    return String(text).replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[char]);
}

function formatInline(text) {
    const codes = [];

    text = text.replace(/`([^`]+)`/g, (_, code) => {
        const key = `%%CODE${codes.length}%%`;
        codes.push(`<code>${code}</code>`);
        return key;
    });

    text = text
        .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
        .replace(/__(.+?)__/g, "<strong>$1</strong>")
        .replace(/\*(.+?)\*/g, "<em>$1</em>")
        .replace(/~~(.+?)~~/g, "<del>$1</del>");

    codes.forEach((code, index) => {
        text = text.replace(`%%CODE${index}%%`, code);
    });

    return text;
}

function renderMarkdown(text) {
    const lines = escapeHTML(text)
        .replace(/\r\n/g, "\n")
        .split("\n");

    let html = "";
    let paragraph = [];
    let listType = null;
    let inCode = false;
    let codeLines = [];

    function closeParagraph() {
        if (paragraph.length) {
            html += `<p>${paragraph.map(formatInline).join("<br>")}</p>`;
            paragraph = [];
        }
    }

    function closeList() {
        if (listType) {
            html += listType === "ul" ? "</ul>" : "</ol>";
            listType = null;
        }
    }

    lines.forEach(line => {
        if (line.trim().startsWith("```")) {
            closeParagraph();
            closeList();

            if (!inCode) {
                inCode = true;
                codeLines = [];
            } else {
                html += `<pre><code>${codeLines.join("\n")}</code></pre>`;
                inCode = false;
            }
            return;
        }

        if (inCode) {
            codeLines.push(line);
            return;
        }

        if (!line.trim()) {
            closeParagraph();
            closeList();
            return;
        }

        const heading = line.match(/^(#{1,3})\s+(.+)$/);

        if (heading) {
            closeParagraph();
            closeList();

            const level = heading[1].length;
            html += `<h${level}>${formatInline(heading[2])}</h${level}>`;
            return;
        }

        const bullet = line.match(/^\s*[-*•]\s+(.+)$/);
        const numbered = line.match(/^\s*\d+[.)]\s+(.+)$/);

        if (bullet || numbered) {
            closeParagraph();

            const type = bullet ? "ul" : "ol";

            if (listType !== type) {
                closeList();
                listType = type;
                html += type === "ul" ? "<ul>" : "<ol>";
            }

            html += `<li>${formatInline((bullet || numbered)[1])}</li>`;
            return;
        }

        closeList();
        paragraph.push(line);
    });

    closeParagraph();
    closeList();

    if (inCode) {
        html += `<pre><code>${codeLines.join("\n")}</code></pre>`;
    }

    return html;
}


// ================================
// ACTION BUTTONS
// ================================

function addActionButtons(message, answerText) {
    const actions = document.createElement("div");
    actions.className = "message-actions";

    const copyBtn = document.createElement("button");
    copyBtn.className = "action-btn copy-btn";
    copyBtn.textContent = "📋 Copy";

    copyBtn.addEventListener("click", async () => {
        try {
            await navigator.clipboard.writeText(answerText);
            copyBtn.textContent = "✓ Copied";
        } catch {
            const temp = document.createElement("textarea");
            temp.value = answerText;
            document.body.appendChild(temp);
            temp.select();
            document.execCommand("copy");
            temp.remove();
            copyBtn.textContent = "✓ Copied";
        }

        setTimeout(() => {
            copyBtn.textContent = "📋 Copy";
        }, 1500);
    });

    const likeBtn = document.createElement("button");
    likeBtn.className = "action-btn like-btn";
    likeBtn.textContent = "👍 Like";

    const dislikeBtn = document.createElement("button");
    dislikeBtn.className = "action-btn dislike-btn";
    dislikeBtn.textContent = "👎 Dislike";

    likeBtn.addEventListener("click", () => {
        const active = likeBtn.classList.contains("selected");
        likeBtn.classList.toggle("selected", !active);
        dislikeBtn.classList.remove("selected");
    });

    dislikeBtn.addEventListener("click", () => {
        const active = dislikeBtn.classList.contains("selected");
        dislikeBtn.classList.toggle("selected", !active);
        likeBtn.classList.remove("selected");
    });

    actions.append(copyBtn, likeBtn, dislikeBtn);
    message.appendChild(actions);
}


// ================================
// ADD MESSAGE
// ================================

function addMessage(text, sender, image = null) {
    const wrapper = document.createElement("div");
    wrapper.className = "message-wrapper";

    const message = document.createElement("div");
    message.classList.add("message");

    if (sender === "user") {
        message.classList.add("user-message");
        message.textContent = text;
    } else {
        message.classList.add("ai-message");
        renderAssistantMessage(message, text);
    }

    if (image) {
        const img = document.createElement("img");
        img.src = image;
        img.style.maxWidth = "250px";
        img.style.display = "block";
        img.style.marginTop = "10px";
        img.style.borderRadius = "10px";
        message.appendChild(img);
    }

    wrapper.appendChild(message);
    messages.appendChild(wrapper);

    chatArea.scrollTop = chatArea.scrollHeight;

    return message;
}


// ================================
// RENDER AI ANSWER
// ================================

function renderAssistantMessage(message, text) {
    message.innerHTML = "";

    const content = document.createElement("div");
    content.className = "message-content";
    content.innerHTML = renderMarkdown(text);

    message.appendChild(content);
    addActionButtons(message, text);
}


// ================================
// IMAGE UPLOAD - 20 MB
// ================================

uploadBtn.addEventListener("click", () => {
    if (!isLoggedIn) {
        alert("Please login with Google first.");
        return;
    }

    imageUpload.click();
});

imageUpload.addEventListener("change", () => {
    const file = imageUpload.files[0];

    if (!file) return;

    if (!file.type.startsWith("image/")) {
        alert("Please select an image.");
        imageUpload.value = "";
        return;
    }

    if (file.size > MAX_IMAGE_SIZE) {
        alert("Image size must be 20 MB or less.");
        imageUpload.value = "";
        return;
    }

    const reader = new FileReader();

    reader.onload = () => {
        selectedImage = {
            mimeType: file.type,
            data: reader.result.split(",")[1],
            preview: reader.result,
            name: file.name
        };

        alert("Image selected: " + file.name);
    };

    reader.onerror = () => {
        alert("Image could not be read. Please try again.");
        selectedImage = null;
        imageUpload.value = "";
    };

    reader.readAsDataURL(file);
});


// ================================
// NEW CHAT
// ================================

function createNewChat() {
    if (!isLoggedIn) return;

    currentChat = {
        id: Date.now().toString(),
        title: "New Chat",
        messages: []
    };

    chats.unshift(currentChat);

    messages.innerHTML = "";
    welcomeScreen.style.display = "block";

    saveChats();
    renderHistory();

    userInput.focus();
}

newChatBtn.addEventListener("click", createNewChat);


// ================================
// SHOW SELECTED CHAT
// ================================

function showChat(chat) {
    currentChat = chat;
    messages.innerHTML = "";

    welcomeScreen.style.display =
        chat.messages.length ? "none" : "block";

    chat.messages.forEach(msg => {
        addMessage(
            msg.text,
            msg.role === "user" ? "user" : "ai"
        );
    });

    renderHistory();

    if (window.innerWidth <= 700) {
        sidebar.classList.remove("active");
    }
}


// ================================
// SEND MESSAGE
// ================================

async function sendMessage() {
    if (!isLoggedIn) {
        alert("Please login with Google first.");
        return;
    }

    const question = userInput.value.trim();

    if ((!question && !selectedImage) || isLoading) return;

    if (!currentChat) createNewChat();

    const imageToSend = selectedImage;

    const finalQuestion = question ||
        "इस तस्वीर को ध्यान से देखकर समझाइए।";

    welcomeScreen.style.display = "none";

    currentChat.messages.push({
        role: "user",
        text: finalQuestion
    });

    if (currentChat.title === "New Chat") {
        currentChat.title = finalQuestion.slice(0, 30);
    }

    addMessage(
        finalQuestion,
        "user",
        imageToSend ? imageToSend.preview : null
    );

    userInput.value = "";
    userInput.style.height = "auto";

    saveChats();

    const loadingMessage = addMessage(
        "VAIBHAV AI is thinking...",
        "ai"
    );

    isLoading = true;
    sendBtn.disabled = true;
    uploadBtn.disabled = true;

    renderHistory();

    try {
        const response = await fetch("/chat", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            credentials: "same-origin",
            body: JSON.stringify({
                message: finalQuestion,
                history: currentChat.messages.slice(0, -1),
                image: imageToSend ? {
                    mimeType: imageToSend.mimeType,
                    data: imageToSend.data
                } : null
            })
        });

        const data = await response.json();

        if (response.status === 401) {
            throw new Error("Please login again.");
        }

        if (!response.ok) {
            throw new Error(data.error || "Server error");
        }

        renderAssistantMessage(loadingMessage, data.reply);

        currentChat.messages.push({
            role: "assistant",
            text: data.reply
        });

        await saveChats();

        selectedImage = null;
        imageUpload.value = "";

    } catch (error) {
        renderAssistantMessage(
            loadingMessage,
            "Error: " + error.message
        );

    } finally {
        isLoading = false;
        sendBtn.disabled = false;
        uploadBtn.disabled = false;
        userInput.focus();
        chatArea.scrollTop = chatArea.scrollHeight;
    }
}

sendBtn.addEventListener("click", sendMessage);


// ================================
// ENTER TO SEND
// ================================

userInput.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        sendMessage();
    }
});


// ================================
// AUTO RESIZE
// ================================

userInput.addEventListener("input", function () {
    this.style.height = "auto";
    this.style.height = this.scrollHeight + "px";
});


// ================================
// CHAT HISTORY
// ================================

function renderHistory() {
    chatHistory.innerHTML = "";

    chats.forEach(chat => {
        const item = document.createElement("div");

        item.className = "history-item";
        item.textContent = chat.title;

        if (currentChat && String(currentChat.id) === String(chat.id)) {
            item.classList.add("active");
        }

        item.addEventListener("click", () => {
            showChat(chat);
        });

        chatHistory.appendChild(item);
    });

    if (chats.length === 0) {
        chatHistory.innerHTML =
            '<p class="empty-history">Your chats will appear here.</p>';
    }
}


// ================================
// SIDEBAR MENU
// ================================

menuBtn.addEventListener("click", () => {
    sidebar.classList.toggle("active");
});


// ================================
// SHARE CHAT
// ================================

shareBtn.addEventListener("click", async () => {
    const text = messages.innerText;

    if (!text.trim()) {
        alert("Share karne ke liye pehle chat karein.");
        return;
    }

    try {
        await navigator.clipboard.writeText(text);
        alert("Chat copied successfully!");
    } catch {
        alert("Chat copy nahi ho payi.");
    }
});


// ================================
// SUGGESTION BUTTONS
// ================================

document.querySelectorAll(".suggestion").forEach(button => {
    button.addEventListener("click", () => {
        userInput.value = button.dataset.prompt;
        sendMessage();
    });
});


// ================================
// GOOGLE LOGIN
// ================================

function initializeGoogleLogin() {
    if (!window.google || !google.accounts) {
        console.warn("Google Login library is not loaded.");
        return;
    }

    google.accounts.id.initialize({
        client_id: "640751577970-9e7ar3rtqli840hkbc3t4lgs49tea0g6.apps.googleusercontent.com",
        callback: handleGoogleLogin
    });

    const loginElement = document.getElementById("googleLogin");

    if (loginElement) {
        google.accounts.id.renderButton(loginElement, {
            theme: "outline",
            size: "large",
            text: "signin_with"
        });
    }
}


// ================================
// GOOGLE LOGIN CALLBACK
// ================================

async function handleGoogleLogin(response) {
    try {
        const result = await fetch("/login", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            credentials: "same-origin",
            body: JSON.stringify({
                credential: response.credential
            })
        });

        const data = await result.json();

        if (!result.ok || !data.success) {
            throw new Error(data.error || "Google Login failed");
        }

        isLoggedIn = true;

        alert("Welcome " + (data.name || "User"));

        await loadChats();

    } catch (error) {
        isLoggedIn = false;
        alert("Login Error: " + error.message);
    }
}


// ================================
// CHECK LOGIN AND START APP
// ================================

async function initializeApp() {
    try {
        const response = await fetch("/api/me", {
            method: "GET",
            credentials: "same-origin"
        });

        if (!response.ok) {
            isLoggedIn = false;
            chats = [];
            currentChat = null;
            messages.innerHTML = "";
            welcomeScreen.style.display = "block";
            renderHistory();

            return;
        }

        const data = await response.json();

        if (data.authenticated === false || data.success === false) {
            isLoggedIn = false;
            chats = [];
            currentChat = null;
            messages.innerHTML = "";
            welcomeScreen.style.display = "block";
            renderHistory();

            return;
        }

        isLoggedIn = true;
        await loadChats();

    } catch (error) {
        console.error("Login check error:", error);

        isLoggedIn = false;
        chats = [];
        currentChat = null;
        messages.innerHTML = "";
        welcomeScreen.style.display = "block";
        renderHistory();
    }
}


// ================================
// START APPLICATION
// ================================

window.addEventListener("load", async function () {
    initializeGoogleLogin();
    await initializeApp();
});
