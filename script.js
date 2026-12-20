
const userInput = document.getElementById("userInput");
const sendBtn = document.getElementById("sendBtn");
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

// New Chat
function createNewChat() {
    currentChat = {
        id: Date.now(),
        title: "New Chat",
        messages: []
    };

    chats.unshift(currentChat);
    messages.innerHTML = "";
    welcomeScreen.style.display = "block";
    renderHistory();
    userInput.focus();
}

newChatBtn.addEventListener("click", createNewChat);

// Add Message
function addMessage(text, sender) {
    const message = document.createElement("div");
    message.classList.add("message");

    if (sender === "user") {
        message.classList.add("user-message");
    } else {
        message.classList.add("ai-message");
    }

    message.textContent = text;
    messages.appendChild(message);
    chatArea.scrollTop = chatArea.scrollHeight;

    return message;
}

// Send Message
async function sendMessage() {
    const question = userInput.value.trim();

    if (!question || isLoading) return;

    if (!currentChat) {
        createNewChat();
    }

    welcomeScreen.style.display = "none";

    currentChat.messages.push({
        role: "user",
        text: question
    });

    if (currentChat.title === "New Chat") {
        currentChat.title = question.slice(0, 30);
    }

    addMessage(question, "user");

    userInput.value = "";
    userInput.style.height = "auto";

    const loadingMessage = addMessage(
        "VAIBHAV AI is thinking...",
        "ai"
    );

    isLoading = true;
    sendBtn.disabled = true;

    renderHistory();

    try {
        const response = await fetch("/chat", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                message: question,
                history: currentChat.messages.slice(0, -1)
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

    } catch (error) {
        loadingMessage.textContent =
            "Error: " + error.message;

    } finally {
        isLoading = false;
        sendBtn.disabled = false;
        userInput.focus();
        chatArea.scrollTop = chatArea.scrollHeight;
    }
}

sendBtn.addEventListener("click", sendMessage);

// Enter to Send
userInput.addEventListener("keydown", function(event) {
    if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        sendMessage();
    }
});

// Auto Resize Textarea
userInput.addEventListener("input", function() {
    this.style.height = "auto";
    this.style.height = this.scrollHeight + "px";
});

// Show Chat History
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

// Sidebar Menu
menuBtn.addEventListener("click", () => {
    sidebar.classList.toggle("active");
});

// Share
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

// Suggestion Buttons
document.querySelectorAll(".suggestion").forEach(button => {
    button.addEventListener("click", () => {
        userInput.value = button.dataset.prompt;
        sendMessage();
    });
});

// Start App
createNewChat();
// Google Login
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
