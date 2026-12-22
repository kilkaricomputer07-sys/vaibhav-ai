
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse
from http.cookies import SimpleCookie

from google import genai
from google.genai import types
from google.oauth2 import id_token
from google.auth.transport import requests as google_requests

import os
import json
import time
import base64
import hmac
import hashlib
import secrets

import psycopg


# =====================================
# CONFIGURATION
# =====================================

API_KEY = os.environ.get("GEMINI_API_KEY")
DATABASE_URL = os.environ.get("DATABASE_URL")

GOOGLE_CLIENT_ID = (
    "640751577970-9e7ar3rtqli840hkbc3t4lgs49tea0g6.apps.googleusercontent.com"
)

DEVELOPER_NAME = "Vaibhav Kumar Jha"

SESSION_SECRET = os.environ.get("SESSION_SECRET")

if not SESSION_SECRET:
    SESSION_SECRET = secrets.token_urlsafe(32)
    print("WARNING: SESSION_SECRET is temporary.")

if not API_KEY:
    raise ValueError("GEMINI_API_KEY not found!")

client = genai.Client(api_key=API_KEY)

request_log = {}

SESSION_DAYS = 14

MAX_IMAGE_SIZE = 20 * 1024 * 1024

# Base64 image + JSON data ke liye 28 MB
MAX_REQUEST_SIZE = 28 * 1024 * 1024


# =====================================
# DATABASE
# =====================================

def get_db_connection():

    if not DATABASE_URL:
        raise RuntimeError("DATABASE_URL not found!")

    connection = psycopg.connect(DATABASE_URL)

    with connection.cursor() as cursor:
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS vaibhav_chats (
                user_sub TEXT NOT NULL,
                chat_id TEXT NOT NULL,
                title TEXT NOT NULL,
                messages JSONB NOT NULL DEFAULT '[]'::jsonb,
                updated_at TIMESTAMPTZ DEFAULT NOW(),
                PRIMARY KEY (user_sub, chat_id)
            )
        """)

    connection.commit()

    return connection


# =====================================
# SESSION FUNCTIONS
# =====================================

def create_session(user):

    payload = {
        "sub": user["sub"],
        "email": user.get("email", ""),
        "name": user.get("name", "User"),
        "exp": int(time.time()) + (SESSION_DAYS * 24 * 60 * 60)
    }

    payload_bytes = json.dumps(payload).encode("utf-8")

    encoded = base64.urlsafe_b64encode(
        payload_bytes
    ).decode("utf-8").rstrip("=")

    signature = hmac.new(
        SESSION_SECRET.encode("utf-8"),
        encoded.encode("utf-8"),
        hashlib.sha256
    ).hexdigest()

    return encoded + "." + signature


def get_logged_in_user(handler):

    try:
        cookie = SimpleCookie()
        cookie.load(handler.headers.get("Cookie", ""))

        if "vaibhav_session" not in cookie:
            return None

        token = cookie["vaibhav_session"].value

        encoded, signature = token.split(".", 1)

        expected_signature = hmac.new(
            SESSION_SECRET.encode("utf-8"),
            encoded.encode("utf-8"),
            hashlib.sha256
        ).hexdigest()

        if not hmac.compare_digest(signature, expected_signature):
            return None

        padded = encoded + "=" * (-len(encoded) % 4)

        payload = json.loads(
            base64.urlsafe_b64decode(padded)
        )

        if payload.get("exp", 0) < int(time.time()):
            return None

        if not payload.get("sub"):
            return None

        return payload

    except Exception:
        return None


# =====================================
# VAIBHAV AI HANDLER
# =====================================

class VAIBHAVHandler(BaseHTTPRequestHandler):

    def send_json(self, data, status=200, cookie_value=None):

        response = json.dumps(
            data, ensure_ascii=False
        ).encode("utf-8")

        self.send_response(status)

        self.send_header(
            "Content-Type",
            "application/json; charset=utf-8"
        )

        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")

        if cookie_value:
            secure = (
                self.headers.get("X-Forwarded-Proto", "")
                == "https"
            )

            cookie_header = (
                "vaibhav_session=" + cookie_value
                + "; Path=/; HttpOnly; SameSite=Lax; Max-Age="
                + str(SESSION_DAYS * 24 * 60 * 60)
            )

            if secure:
                cookie_header += "; Secure"

            self.send_header("Set-Cookie", cookie_header)

        self.end_headers()
        self.wfile.write(response)

    # =================================
    # READ REQUEST BODY
    # =================================

    def read_json(self, maximum_size=MAX_REQUEST_SIZE):

        try:
            length = int(self.headers.get("Content-Length", 0))
        except (TypeError, ValueError):
            raise ValueError("Invalid request size")

        if length <= 0 or length > maximum_size:
            raise ValueError("Invalid request size")

        raw_data = self.rfile.read(length)

        if len(raw_data) != length:
            raise ValueError("Incomplete request data")

        return json.loads(raw_data.decode("utf-8"))

    # =================================
    # SEND STATIC FILE
    # =================================

    def send_file(self, filename, content_type):

        try:
            with open(filename, "rb") as file:
                content = file.read()

            self.send_response(200)
            self.send_header("Content-Type", content_type)
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            self.wfile.write(content)

        except FileNotFoundError:
            self.send_error(404, filename + " not found")

    # =================================
    # GET REQUEST
    # =================================

    def do_GET(self):

        path = urlparse(self.path).path

        if path == "/":
            self.send_file(
                "index.html",
                "text/html; charset=utf-8"
            )

        elif path == "/style.css":
            self.send_file(
                "style.css",
                "text/css; charset=utf-8"
            )

        elif path == "/script.js":
            self.send_file(
                "script.js",
                "application/javascript; charset=utf-8"
            )

        elif path == "/api/me":

            user = get_logged_in_user(self)

            if not user:
                self.send_json({
                    "loggedIn": False
                }, 401)
                return

            self.send_json({
                "loggedIn": True,
                "name": user.get("name", "User"),
                "email": user.get("email", "")
            })

        elif path == "/api/chats":

            user = get_logged_in_user(self)

            if not user:
                self.send_json({
                    "error": "Please login first."
                }, 401)
                return

            try:
                connection = get_db_connection()

                with connection:
                    with connection.cursor() as cursor:

                        cursor.execute("""
                            SELECT chat_id, title, messages
                            FROM vaibhav_chats
                            WHERE user_sub = %s
                            ORDER BY updated_at DESC
                        """, (user["sub"],))

                        rows = cursor.fetchall()

                connection.close()

                chats = []

                for row in rows:
                    chats.append({
                        "id": row[0],
                        "title": row[1],
                        "messages": row[2] or []
                    })

                self.send_json({
                    "success": True,
                    "chats": chats
                })

            except Exception as error:
                print("LOAD CHATS ERROR:", error)

                self.send_json({
                    "error": "Could not load chat history."
                }, 500)

        else:
            self.send_error(404)

    # =================================
    # GOOGLE LOGIN
    # =================================

    def handle_google_login(self):

        try:
            data = self.read_json(16 * 1024)

            credential = data.get("credential")

            if not isinstance(credential, str) or not credential:
                self.send_json({
                    "success": False,
                    "error": "Google credential missing."
                }, 400)
                return

            user = id_token.verify_oauth2_token(
                credential,
                google_requests.Request(),
                GOOGLE_CLIENT_ID
            )

            if not user.get("sub"):
                self.send_json({
                    "success": False
                }, 401)
                return

            session_token = create_session(user)

            self.send_json({
                "success": True,
                "name": user.get("name", "User"),
                "email": user.get("email", "")
            }, cookie_value=session_token)

        except Exception as error:

            print("GOOGLE LOGIN ERROR:", error)

            self.send_json({
                "success": False,
                "error": "Google login failed."
            }, 401)

    # =================================
    # SAVE CHAT HISTORY
    # =================================

    def handle_save_chats(self):

        user = get_logged_in_user(self)

        if not user:
            self.send_json({
                "error": "Please login first."
            }, 401)
            return

        try:
            data = self.read_json(8 * 1024 * 1024)

            # Single chat aur old chats-list dono support
            if isinstance(data.get("chats"), list):
                chats = data["chats"]
            else:
                chats = [data]

            if not isinstance(chats, list):
                self.send_json({
                    "error": "Invalid chat data."
                }, 400)
                return

            if len(chats) > 500:
                self.send_json({
                    "error": "Too many chats."
                }, 400)
                return

            connection = get_db_connection()

            with connection:
                with connection.cursor() as cursor:

                    for chat in chats:

                        if not isinstance(chat, dict):
                            continue

                        chat_id = str(
                            chat.get("id") or chat.get("chat_id") or ""
                        )[:100]

                        title = str(
                            chat.get("title", "New Chat")
                        )[:200]

                        messages = chat.get("messages", [])

                        if not chat_id:
                            continue

                        if not isinstance(messages, list):
                            continue

                        if len(messages) > 2000:
                            continue

                        cursor.execute("""
                            INSERT INTO vaibhav_chats
                            (user_sub, chat_id, title, messages, updated_at)
                            VALUES (%s, %s, %s, %s::jsonb, NOW())

                            ON CONFLICT (user_sub, chat_id)
                            DO UPDATE SET
                                title = EXCLUDED.title,
                                messages = EXCLUDED.messages,
                                updated_at = NOW()
                        """, (
                            user["sub"],
                            chat_id,
                            title,
                            json.dumps(messages, ensure_ascii=False)
                        ))

            connection.close()

            self.send_json({
                "success": True
            })

        except Exception as error:

            print("SAVE CHATS ERROR:", error)

            self.send_json({
                "error": "Could not save chat history."
            }, 500)

    # =================================
    # DEVELOPER QUESTION CHECK
    # =================================

    def is_developer_question(self, question):

        q = question.lower().strip()

        keywords = [
            "who developed you",
            "who made you",
            "who created you",
            "who is your developer",
            "who is your creator",
            "who built you",
            "your developer",
            "your creator",
            "developed by whom",
            "tumhe kisne banaya",
            "tumko kisne banaya",
            "aapko kisne banaya",
            "kisne banaya hai",
            "kisne develop kiya",
            "tumhe kisne develop",
            "aapko kisne develop",
            "tumhara developer",
            "aapka developer",
            "tumhara creator",
            "aapka creator",
            "developer kaun hai",
            "creator kaun hai",
            "develop kisne kiya",
            "banane wala kaun",
            "kisne create kiya"
        ]

        return any(word in q for word in keywords)

    # =================================
    # CHAT REQUEST
    # =================================

    def handle_chat(self):

        user = get_logged_in_user(self)

        if not user:
            self.send_json({
                "error": "Please login with Google first."
            }, 401)
            return

        now = time.time()
        ip = self.client_address[0]

        recent_requests = [
            t for t in request_log.get(ip, [])
            if now - t < 60
        ]

        if len(recent_requests) >= 10:
            self.send_json({
                "error": "Too many requests. Please wait."
            }, 429)
            return

        recent_requests.append(now)
        request_log[ip] = recent_requests

        try:
            data = self.read_json()

            question = data.get("message", "")
            history = data.get("history", [])
            image_data = data.get("image")

            if not isinstance(question, str):
                self.send_json({
                    "error": "Invalid message."
                }, 400)
                return

            if not question.strip():
                self.send_json({
                    "error": "Message is empty."
                }, 400)
                return

            # DIRECT DEVELOPER ANSWER

            if self.is_developer_question(question):

                q = question.lower()

                if any(word in q for word in [
                    "who", "developer", "created",
                    "creator", "made", "built"
                ]):
                    reply = (
                        "I was developed by "
                        + DEVELOPER_NAME
                        + "."
                    )
                else:
                    reply = (
                        "मुझे "
                        + DEVELOPER_NAME
                        + " ने विकसित किया है।"
                    )

                self.send_json({"reply": reply})
                return

            # CONVERSATION HISTORY

            conversation = []

            if isinstance(history, list):

                for item in history:

                    if not isinstance(item, dict):
                        continue

                    role = item.get("role", "")
                    text = item.get("text", "")

                    if (
                        role in ["user", "assistant"]
                        and isinstance(text, str)
                    ):
                        conversation.append(
                            ("User: " if role == "user"
                             else "VAIBHAV AI: ") + text
                        )

            conversation.append("User: " + question)

            # AI PROMPT

            prompt = (
                "You are VAIBHAV AI, a helpful personal AI assistant. "
                "You were developed by Vaibhav Kumar Jha. "
                "Always reply in the same language as the user's question. "
                "If the user asks in Hindi, reply in Hindi using Devanagari script. "
                "If the user asks in English, reply in English. "
                "Understand Hindi, English and Hinglish. "
                "Use clear headings, bullet points and bold important words "
                "when appropriate. "
                "When an image is provided, carefully analyze it and answer "
                "the user's question about that image.\n\n"
                + "\n".join(conversation)
            )

            contents = [prompt]

            # IMAGE PROCESSING - 20 MB

            if image_data:

                if not isinstance(image_data, dict):
                    self.send_json({
                        "error": "Invalid image data."
                    }, 400)
                    return

                mime_type = image_data.get("mimeType", "")
                encoded_image = image_data.get("data", "")

                allowed_types = [
                    "image/jpeg",
                    "image/png",
                    "image/webp"
                ]

                if mime_type not in allowed_types:
                    self.send_json({
                        "error": "Please upload JPG, PNG or WEBP image."
                    }, 400)
                    return

                if not isinstance(encoded_image, str):
                    self.send_json({
                        "error": "Invalid image data."
                    }, 400)
                    return

                # Encoded data ki length check
                if len(encoded_image) > ((MAX_IMAGE_SIZE + 2) // 3) * 4:
                    self.send_json({
                        "error": "Image must be 20 MB or less."
                    }, 413)
                    return

                image_bytes = base64.b64decode(
                    encoded_image,
                    validate=True
                )

                if len(image_bytes) > MAX_IMAGE_SIZE:
                    self.send_json({
                        "error": "Image must be 20 MB or less."
                    }, 413)
                    return

                image_part = types.Part.from_bytes(
                    data=image_bytes,
                    mime_type=mime_type
                )

                contents.append(image_part)

            # GEMINI MODEL

            selected_model = "gemini-3.5-flash-lite"

            print("Selected AI Model:", selected_model)

            result = client.models.generate_content(
                model=selected_model,
                contents=contents
            )

            self.send_json({
                "reply": result.text or "No response received."
            })

        except Exception as error:

            print("CHAT ERROR:", error)

            self.send_json({
                "error": str(error)
            }, 500)

    # =================================
    # POST REQUEST
    # =================================

    def do_POST(self):

        path = urlparse(self.path).path

        if path == "/login":
            self.handle_google_login()

        elif path == "/api/chats":
            self.handle_save_chats()

        elif path == "/chat":
            self.handle_chat()

        else:
            self.send_json({
                "error": "Invalid endpoint."
            }, 404)

    # =================================
    # OPTIONS REQUEST
    # =================================

    def do_OPTIONS(self):
        self.send_json({})


# =====================================
# START SERVER
# =====================================

PORT = int(os.environ.get("PORT", 8000))

print("===================================")
print("       VAIBHAV AI SERVER")
print("===================================")
print("Server running on port:", PORT)
print("Developer:", DEVELOPER_NAME)
print("Maximum image size: 20 MB")
print("Stop server: CTRL + C")

server = ThreadingHTTPServer(
    ("0.0.0.0", PORT),
    VAIBHAVHandler
)

server.serve_forever()
