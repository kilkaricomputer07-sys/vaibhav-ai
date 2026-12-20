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

let chats = [];
let currentChat = null;
let isLoading = false;
let selectedImage = null;
// SAVE CHAT HISTORY

function saveChats() {
    localStorage.setItem("vaibhav_chats", JSON.stringify(chats));

    if (currentChat) {
        localStorage.setItem("vaibhav_current_chat", currentChat.id);
    }
}

// LOAD CHAT HISTORY

function loadChats() {
    try {
        chats = JSON.parse(
            localStorage.getItem("vaibhav_chats")
        ) || [];

        const savedId = localStorage.getItem("vaibhav_current_chat");

        currentChat = chats.find(
            chat => String(chat.id) === String(savedId)
        ) || null;

    } catch (error) {
        chats = [];
        currentChat = null;
    }
}


// IMAGE UPLOAD

uploadBtn.addEventListener("click", () => {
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

    if (file.size > 5 * 1024 * 1024) {
        alert("Image size must be less than 5 MB.");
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

    reader.readAsDataURL(file);
});


// NEW CHAT

function createNewChat() {

    currentChat = {
        id: Date.now(),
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


// ADD MESSAGE

function addMessage(text, sender, image = null) {

    const message = document.createElement("div");

    message.classList.add("message");

    if (sender === "user") {
        message.classList.add("user-message");
    } else {
        message.classList.add("ai-message");
    }

    message.textContent = text;

    if (image) {

        const img = document.createElement("img");

        img.src = image;
        img.style.maxWidth = "250px";
        img.style.display = "block";
        img.style.marginTop = "10px";
        img.style.borderRadius = "10px";

        message.appendChild(img);
    }

    messages.appendChild(message);

    chatArea.scrollTop = chatArea.scrollHeight;

    return message;
}


// SEND MESSAGE

async function sendMessage() {

    const question = userInput.value.trim();

    if ((!question && !selectedImage) || isLoading) return;

    if (!currentChat) {
        createNewChat();
    }

    const imageToSend = selectedImage;

    const finalQuestion = question ||
        "इस तस्वीर को ध्यान से देखकर समझाइए।";

    welcomeScreen.style.display = "none";

    currentChat.messages.push({
        role: "user",
        text: finalQuestion
    });
    saveChats();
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

        if (!response.ok) {
            throw new Error(data.error || "Server error");
        }

        loadingMessage.textContent = data.reply;

        currentChat.messages.push({
            role: "assistant",
            text: data.reply
        });
        saveChats();

        selectedImage = null;
        imageUpload.value = "";

    } catch (error) {

        loadingMessage.textContent =
            "Error: " + error.message;

    } finally {

        isLoading = false;

        sendBtn.disabled = false;
        uploadBtn.disabled = false;

        userInput.focus();

        chatArea.scrollTop = chatArea.scrollHeight;
    }
}

sendBtn.addEventListener("click", sendMessage);


// ENTER TO SEND

userInput.addEventListener("keydown", function(event) {

    if (event.key === "Enter" && !event.shiftKey) {

        event.preventDefault();

        sendMessage();
    }

});


// AUTO RESIZE TEXTAREA

userInput.addEventListener("input", function() {

    this.style.height = "auto";

    this.style.height = this.scrollHeight + "px";

});


// CHAT HISTORY

function renderHistory() {

    chatHistory.innerHTML = "";

    chats.forEach(chat => {

        const item = document.createElement("div");

        item.className = "history-item";
        item.textContent = chat.title;

        item.addEventListener("click", () => {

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

            if (window.innerWidth <= 700) {
                sidebar.classList.remove("active");
            }

        });

        chatHistory.appendChild(item);

    });

    if (chats.length === 0) {

        chatHistory.innerHTML =
            '<p class="empty-history">Your chats will appear here.</p>';

    }

}


// SIDEBAR MENU

menuBtn.addEventListener("click", () => {

    sidebar.classList.toggle("active");

});


// SHARE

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


// SUGGESTION BUTTONS

document.querySelectorAll(".suggestion").forEach(button => {

    button.addEventListener("click", () => {

        userInput.value = button.dataset.prompt;

        sendMessage();

    });

});


// START APP

loadChats();

if (currentChat) {

    messages.innerHTML = "";

    welcomeScreen.style.display =
        currentChat.messages.length ? "none" : "block";

    currentChat.messages.forEach(msg => {

        addMessage(
            msg.text,
            msg.role === "user" ? "user" : "ai"
        );

    });

    renderHistory();

} else {

    createNewChat();

}


// GOOGLE LOGIN

window.onload = function () {

    google.accounts.id.initialize({

        client_id: "640751577970-9e7ar3rtqli840hkbc3t4lgs49tea0g6.apps.googleusercontent.com",

        callback: handleGoogleLogin

    });

    google.accounts.id.renderButton(

        document.getElementById("googleLogin"),

        {
            theme: "outline",
            size: "large",
            text: "signin_with"
        }

    );

};


function handleGoogleLogin(response) {

    fetch("/login", {

        method: "POST",

        headers: {
            "Content-Type": "application/json"
        },

        body: JSON.stringify({
            credential: response.credential
        })

    })

    .then(res => res.json())

    .then(data => {

        if (data.success) {

            alert("Welcome " + data.name);

        } else {

            alert("Google Login failed");

        }

    })

    .catch(error => {

        alert("Login Error: " + error.message);

    });

}
