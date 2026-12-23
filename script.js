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

        if (currentChat && String(currentChat.id) === String(chat.id)) {
            item.classList.add("active");
        }

        const title = document.createElement("span");
        title.className = "history-title";
        title.textContent = chat.title;

        const menuBtn = document.createElement("button");
        menuBtn.className = "chat-menu-btn";
        menuBtn.textContent = "⋮";
        menuBtn.type = "button";

        const menu = document.createElement("div");
        menu.className = "chat-options hidden";

        const pin = document.createElement("button");
        pin.textContent = "📌 Pin Chat";

        const share = document.createElement("button");
        share.textContent = "🔗 Share Chat";

        const del = document.createElement("button");
        del.textContent = "🗑️ Delete Chat";

        menu.append(pin, share, del);
        item.append(title, menuBtn, menu);

        title.addEventListener("click", () => showChat(chat));

        menuBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            menu.classList.toggle("hidden");
        });

        share.addEventListener("click", async () => {
            const text = (chat.messages || [])
                .map(m => `${m.role}: ${m.content}`)
                .join("\n\n");

            try {
                await navigator.clipboard.writeText(text);
                alert("Chat copied!");
            } catch {
                alert("Chat copy failed.");
            }
            menu.classList.add("hidden");
        });

        pin.addEventListener("click", () => {
            chat.pinned = !chat.pinned;
            saveChats();
            renderHistory();
        });

        del.addEventListener("click", () => {
            if (!confirm("Delete this chat?")) return;

            chats = chats.filter(c => String(c.id) !== String(chat.id));

            if (currentChat && String(currentChat.id) === String(chat.id)) {
                currentChat = null;
                messages.innerHTML = "";
            }

            renderHistory();
            menu.classList.add("hidden");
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
        loginElement.innerHTML = "";

        if (isLoggedIn) {
            const logoutBtn = document.createElement("button");

            logoutBtn.textContent = "Logout";
            logoutBtn.className = "logout-btn";
            logoutBtn.addEventListener("click", logoutUser);

            loginElement.appendChild(logoutBtn);

        } else {
            google.accounts.id.renderButton(loginElement, {
                theme: "outline",
                size: "large",
                text: "signin_with"
            });
        }
    }
}


// ================================
// LOGOUT
// ================================

async function logoutUser() {
    try {
        const response = await fetch("/logout", {
            method: "POST",
            credentials: "same-origin"
        });

        const data = await response.json();

        if (data.success) {
            isLoggedIn = false;
            chats = [];
            currentChat = null;
            messages.innerHTML = "";
            chatHistory.innerHTML = "";
            welcomeScreen.style.display = "block";

            location.reload();
        }

    } catch (error) {
        alert("Logout failed: " + error.message);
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
        initializeGoogleLogin();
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
        initializeGoogleLogin();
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
    await initializeApp();
});

// ============================================
// VAIBHAV AI - PHOTO STUDIO
// ============================================

;(function () {

    const photoBtn = document.getElementById("photoStudioBtn");
    const chatSection = document.getElementById("chatSection");
    const studioSection = document.getElementById("photoStudioSection");

    if (!photoBtn || !studioSection) return;

    // OPEN PHOTO STUDIO
    photoBtn.addEventListener("click", function () {
        if (chatSection) chatSection.style.display = "none";
        studioSection.style.display = "block";
    });

    // TABS
    const editorTab = document.getElementById("editorTab");
    const generatorTab = document.getElementById("generatorTab");
    const editorPanel = document.getElementById("photoEditorPanel");
    const generatorPanel = document.getElementById("imageGeneratorPanel");

    editorTab.addEventListener("click", function () {
        editorPanel.style.display = "block";
        generatorPanel.style.display = "none";
        editorTab.classList.add("active");
        generatorTab.classList.remove("active");
    });

    generatorTab.addEventListener("click", function () {
        editorPanel.style.display = "none";
        generatorPanel.style.display = "block";
        generatorTab.classList.add("active");
        editorTab.classList.remove("active");
    });

    // PHOTO EDITOR
    const canvas = document.getElementById("editorCanvas");
    const ctx = canvas.getContext("2d");

    const upload = document.getElementById("editorImageUpload");
    const choose = document.getElementById("chooseEditorImage");
    const placeholder = document.getElementById("editorPlaceholder");

    let originalImage = null;
    let rotation = 0;
    let flipped = false;

    let brightness = 100;
    let contrast = 100;
    let saturation = 100;
    let grayscale = 0;

    let selectedPresetFilter = "none";

    // FREE FILTER PANEL
    const filterPanel = document.createElement("div");
    filterPanel.id = "freePhotoFilters";

    filterPanel.innerHTML = `
        <h3>10 Free Photo Filters</h3>

        <div class="filter-buttons">
            <button data-filter="none">Original</button>
            <button data-filter="sepia(100%)">Sepia</button>
            <button data-filter="grayscale(100%)">Black & White</button>
            <button data-filter="saturate(180%)">Vivid</button>
            <button data-filter="brightness(115%) saturate(140%)">Bright Pop</button>
            <button data-filter="sepia(40%) contrast(90%)">Vintage</button>
            <button data-filter="sepia(25%) saturate(130%)">Warm</button>
            <button data-filter="hue-rotate(20deg) saturate(110%)">Cool</button>
            <button data-filter="contrast(85%) brightness(110%)">Soft</button>
            <button data-filter="contrast(150%) saturate(120%)">Dramatic</button>
        </div>
    `;

    canvas.parentElement.appendChild(filterPanel);

    filterPanel.querySelectorAll("button").forEach(button => {
        button.addEventListener("click", function () {
            selectedPresetFilter = this.dataset.filter;

            filterPanel.querySelectorAll("button").forEach(btn => {
                btn.classList.remove("active");
            });

            this.classList.add("active");
            drawImage();
        });
    });

    // CHOOSE IMAGE
    choose.addEventListener("click", function () {
        upload.click();
    });

    // UPLOAD IMAGE
    upload.addEventListener("change", function (event) {

        const file = event.target.files[0];

        if (!file) return;

        if (!file.type.startsWith("image/")) {
            alert("Please select an image file.");
            return;
        }

        const reader = new FileReader();

        reader.onload = function (e) {

            const img = new Image();

            img.onload = function () {

                originalImage = img;
                rotation = 0;
                flipped = false;

                brightness = 100;
                contrast = 100;
                saturation = 100;
                grayscale = 0;
                selectedPresetFilter = "none";

                document.getElementById("brightnessControl").value = 100;
                document.getElementById("contrastControl").value = 100;
                document.getElementById("saturationControl").value = 100;
                document.getElementById("grayscaleControl").value = 0;

                placeholder.style.display = "none";

                drawImage();
            };

            img.src = e.target.result;
        };

        reader.readAsDataURL(file);
    });

    // DRAW IMAGE
    function drawImage() {

        if (!originalImage) return;

        const width = originalImage.width;
        const height = originalImage.height;

        const sideways = Math.abs(rotation % 180) === 90;

        canvas.width = sideways ? height : width;
        canvas.height = sideways ? width : height;

        ctx.clearRect(0, 0, canvas.width, canvas.height);

        ctx.save();

        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.rotate(rotation * Math.PI / 180);

        ctx.scale(flipped ? -1 : 1, 1);

        ctx.filter =
            "brightness(" + brightness + "%) " +
            "contrast(" + contrast + "%) " +
            "saturate(" + saturation + "%) " +
            "grayscale(" + grayscale + "%) " +
            selectedPresetFilter;

        ctx.drawImage(
            originalImage,
            -width / 2,
            -height / 2,
            width,
            height
        );

        ctx.restore();
        ctx.filter = "none";
    }

    // BRIGHTNESS
    document.getElementById("brightnessControl")
        .addEventListener("input", function () {
            brightness = this.value;
            drawImage();
        });

    // CONTRAST
    document.getElementById("contrastControl")
        .addEventListener("input", function () {
            contrast = this.value;
            drawImage();
        });

    // SATURATION
    document.getElementById("saturationControl")
        .addEventListener("input", function () {
            saturation = this.value;
            drawImage();
        });

    // GRAYSCALE
    document.getElementById("grayscaleControl")
        .addEventListener("input", function () {
            grayscale = this.value;
            drawImage();
        });

    // ROTATE
    document.getElementById("rotateImage")
        .addEventListener("click", function () {

            if (!originalImage) return;

            rotation = (rotation + 90) % 360;
            drawImage();
        });

    // FLIP
    document.getElementById("flipImage")
        .addEventListener("click", function () {

            if (!originalImage) return;

            flipped = !flipped;
            drawImage();
        });

    // RESET
    document.getElementById("resetEditor")
        .addEventListener("click", function () {

            if (!originalImage) return;

            rotation = 0;
            flipped = false;

            brightness = 100;
            contrast = 100;
            saturation = 100;
            grayscale = 0;
            selectedPresetFilter = "none";

            document.getElementById("brightnessControl").value = 100;
            document.getElementById("contrastControl").value = 100;
            document.getElementById("saturationControl").value = 100;
            document.getElementById("grayscaleControl").value = 0;

            filterPanel.querySelectorAll("button").forEach(btn => {
                btn.classList.remove("active");
            });

            drawImage();
        });

    // DOWNLOAD EDITED IMAGE
    document.getElementById("downloadEditedImage")
        .addEventListener("click", function () {

            if (!originalImage) {
                alert("Please upload a photo first.");
                return;
            }

            const link = document.createElement("a");

            link.download = "VAIBHAV-AI-Edited-Photo.png";
            link.href = canvas.toDataURL("image/png");

            link.click();
        });

    // CROP
    document.getElementById("cropImage")
        .addEventListener("click", function () {

            if (!originalImage) {
                alert("Please upload a photo first.");
                return;
            }

            const x = Number(prompt("Enter starting X position:", "0"));
            const y = Number(prompt("Enter starting Y position:", "0"));
            const w = Number(prompt("Enter crop width:", canvas.width));
            const h = Number(prompt("Enter crop height:", canvas.height));

            if (![x, y, w, h].every(Number.isFinite) ||
                w <= 0 || h <= 0 ||
                x < 0 || y < 0 ||
                x + w > canvas.width ||
                y + h > canvas.height) {

                alert("Invalid crop values.");
                return;
            }

            const temp = document.createElement("canvas");
            temp.width = w;
            temp.height = h;

            temp.getContext("2d").drawImage(
                canvas,
                x, y, w, h,
                0, 0, w, h
            );

            const img = new Image();

            img.onload = function () {
                originalImage = img;
                rotation = 0;
                flipped = false;
                brightness = 100;
                contrast = 100;
                saturation = 100;
                grayscale = 0;
                selectedPresetFilter = "none";
                drawImage();
            };

            img.src = temp.toDataURL("image/png");
        });

    // RESIZE
    document.getElementById("resizeImage")
        .addEventListener("click", function () {

            if (!originalImage) {
                alert("Please upload a photo first.");
                return;
            }

            const w = Number(prompt("Enter new width:", canvas.width));
            const h = Number(prompt("Enter new height:", canvas.height));

            if (!Number.isInteger(w) || !Number.isInteger(h) ||
                w < 1 || h < 1 || w > 5000 || h > 5000) {

                alert("Enter valid dimensions between 1 and 5000.");
                return;
            }

            const temp = document.createElement("canvas");
            temp.width = w;
            temp.height = h;

            temp.getContext("2d").drawImage(canvas, 0, 0, w, h);

            const img = new Image();

            img.onload = function () {
                originalImage = img;
                rotation = 0;
                flipped = false;
                brightness = 100;
                contrast = 100;
                saturation = 100;
                grayscale = 0;
                selectedPresetFilter = "none";
                drawImage();
            };

            img.src = temp.toDataURL("image/png");
        });

    // ADD TEXT
    document.getElementById("addImageText")
        .addEventListener("click", function () {

            if (!originalImage) {
                alert("Please upload a photo first.");
                return;
            }

            const text = prompt("Enter text to add:");

            if (!text) return;

            const fontSize = Math.max(12, Math.round(canvas.width / 20));

            ctx.save();
            ctx.font = "bold " + fontSize + "px Arial";
            ctx.textAlign = "center";
            ctx.fillStyle = "white";
            ctx.strokeStyle = "black";
            ctx.lineWidth = Math.max(2, fontSize / 12);

            ctx.strokeText(text, canvas.width / 2, canvas.height - 30);
            ctx.fillText(text, canvas.width / 2, canvas.height - 30);

            ctx.restore();

            const img = new Image();

            img.onload = function () {
                originalImage = img;
                rotation = 0;
                flipped = false;
                brightness = 100;
                contrast = 100;
                saturation = 100;
                grayscale = 0;
                selectedPresetFilter = "none";
                drawImage();
            };

            img.src = canvas.toDataURL("image/png");
        });

    // BACKGROUND REMOVAL
    document.getElementById("removeBackground")
        .addEventListener("click", function () {
            alert("AI Background Removal API is not connected yet.");
        });

    // AI ENHANCEMENT
    document.getElementById("enhanceImage")
        .addEventListener("click", function () {
            alert("AI Enhancement API is not connected yet.");
        });

    // AI IMAGE GENERATOR
document.getElementById("generateImageBtn")
    .addEventListener("click", async function () {

        const promptText =
            document.getElementById("imagePrompt").value.trim();

        const status =
            document.getElementById("generationStatus");

        const button = this;

        if (!promptText) {
            alert("Please describe the image you want to generate.");
            return;
        }

        button.disabled = true;
        status.textContent = "Generating your image... Please wait.";

        try {

            const response = await fetch("/api/generate-image", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    prompt: promptText
                })
            });

            const data = await response.json();

            if (!response.ok || !data.success) {
                throw new Error(data.error || "Image generation failed.");
            }

            const image = document.createElement("img");

            image.src = data.image;
            image.alt = "AI Generated Image";

            image.style.width = "100%";
            image.style.maxWidth = "600px";
            image.style.borderRadius = "12px";
            image.style.marginTop = "15px";

            const resultArea =
                document.getElementById("generationStatus");

            resultArea.textContent = "";
            resultArea.appendChild(image);

            const downloadBtn = document.createElement("a");

downloadBtn.href = data.image;
downloadBtn.download = "VAIBHAV_AI_Image.png";
downloadBtn.textContent = "⬇ Download Image";

downloadBtn.style.display = "inline-block";
downloadBtn.style.marginTop = "12px";
downloadBtn.style.padding = "10px 20px";
downloadBtn.style.background = "#2563eb";
downloadBtn.style.color = "white";
downloadBtn.style.borderRadius = "8px";
downloadBtn.style.textDecoration = "none";

resultArea.appendChild(downloadBtn);

            status.setAttribute("data-generated-image", "true");

        } catch (error) {

            status.textContent = error.message;
            console.error("Image generation error:", error);

        } finally {

            button.disabled = false;

        }

    });


})();