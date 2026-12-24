from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse
from http.cookies import SimpleCookie

from google import genai
from google.genai import types
from google.oauth2 import id_token
from google.auth.transport import requests as google_requests

from openai import OpenAI

import os
import urllib.request
import urllib.error
import json
import time
import base64
import hmac
import hashlib
import secrets
import psycopg
import smtplib
from email.message import EmailMessage

# =====================================
# CONFIGURATION
# =====================================

GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY")
OPENAI_API_KEY = os.environ.get("OPENAI_API_KEY")
GROQ_API_KEY = os.environ.get("GROQ_API_KEY")
OPENROUTER_API_KEY = os.environ.get("OPENROUTER_API_KEY")

# IMAGE GENERATION API CONFIGURATION

CLOUDFLARE_API_TOKEN = os.environ.get("CLOUDFLARE_API_TOKEN")
CLOUDFLARE_ACCOUNT_ID = os.environ.get("CLOUDFLARE_ACCOUNT_ID")

POLLINATIONS_API_KEY = os.environ.get("POLLINATIONS_API_KEY")

STABILITY_API_KEY_1 = os.environ.get("STABILITY_API_KEY_1")
STABILITY_API_KEY_2 = os.environ.get("STABILITY_API_KEY_2")

CLOUDINARY_URL = os.environ.get("CLOUDINARY_URL")
DATABASE_URL = os.environ.get("DATABASE_URL")
SESSION_SECRET = os.environ.get("SESSION_SECRET")

GOOGLE_CLIENT_ID = (
    "640751577970-9e7ar3rtqli840hkbc3t4lgs49tea0g6.apps.googleusercontent.com"
)

DEVELOPER_NAME = "Vaibhav Kumar Jha"

SESSION_SECRET = os.environ.get("SESSION_SECRET")

SESSION_DAYS = 14

MAX_IMAGE_SIZE = 20 * 1024 * 1024
MAX_REQUEST_SIZE = 28 * 1024 * 1024

if not SESSION_SECRET:
    raise ValueError("SESSION_SECRET not found!")

gemini_client = (
    genai.Client(api_key=GEMINI_API_KEY)
    if GEMINI_API_KEY else None
)

openai_client = (
    OpenAI(api_key=OPENAI_API_KEY)
    if OPENAI_API_KEY else None
)

groq_client = (
    OpenAI(
        api_key=GROQ_API_KEY,
        base_url="https://api.groq.com/openai/v1"
    )
    if GROQ_API_KEY else None
)

openrouter_client = (
    OpenAI(
        api_key=OPENROUTER_API_KEY,
        base_url="https://openrouter.ai/api/v1"
    )
    if OPENROUTER_API_KEY else None
)

request_log = {}

# =====================================
# AI TIMEOUT SETTINGS
# =====================================

AI_TIMEOUT = 25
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

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS vaibhav_devices (
                id BIGSERIAL PRIMARY KEY,
                user_sub TEXT,
                code_hash TEXT UNIQUE,
                token_hash TEXT UNIQUE,
                status TEXT NOT NULL DEFAULT 'pending',
                expires_at TIMESTAMPTZ NOT NULL,
                created_at TIMESTAMPTZ DEFAULT NOW()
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
        "exp": int(time.time()) + (SESSION_DAYS * 86400)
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
        cookie_header = handler.headers.get("Cookie", "")

        print("SESSION DEBUG: Cookie received:", bool(cookie_header))
        print("COOKIE NAMES:", [x.strip().split("=", 1)[0] for x in cookie_header.split(";")])

        session_token = None

        for item in cookie_header.split(";"):
            item = item.strip()

            if item.startswith("vaibhav_session="):
                session_token = item.split("=", 1)[1]
                break

        if not session_token:
            print("SESSION ERROR: Cookie not found")
            return None

        encoded, signature = session_token.split(".", 1)

        expected = hmac.new(
            SESSION_SECRET.encode("utf-8"),
            encoded.encode("utf-8"),
            hashlib.sha256
        ).hexdigest()

        if not hmac.compare_digest(signature, expected):
            print("SESSION ERROR: Signature mismatch")
            return None

        padded = encoded + "=" * (-len(encoded) % 4)

        payload = json.loads(
            base64.urlsafe_b64decode(padded)
        )

        if payload.get("exp", 0) < int(time.time()):
            print("SESSION ERROR: Session expired")
            return None

        if not payload.get("sub"):
            print("SESSION ERROR: User ID missing")
            return None

        print("SESSION VERIFIED:", payload.get("name"))

        return payload

    except Exception as error:
        print("SESSION ERROR:", str(error))
        return None

        token = cookie["vaibhav_session"].value
        encoded, signature = token.split(".", 1)

        expected = hmac.new(
            SESSION_SECRET.encode("utf-8"),
            encoded.encode("utf-8"),
            hashlib.sha256
        ).hexdigest()

        if not hmac.compare_digest(signature, expected):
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
# AI PROMPT
# =====================================

def create_prompt(question, history):

    conversation = []

    if isinstance(history, list):

        for item in history:

            if not isinstance(item, dict):
                continue

            role = item.get("role")
            text = item.get("text", "")

            if role in ["user", "assistant"] and isinstance(text, str):

                name = "User" if role == "user" else "VAIBHAV AI"

                conversation.append(name + ": " + text)

    conversation.append("User: " + question)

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
    )

    return prompt + "\n".join(conversation)


# =====================================
# GEMINI AI
# =====================================

def ask_gemini(prompt, image_bytes=None, mime_type=None):

    if not gemini_client:
        raise RuntimeError("Gemini API key not configured.")

    contents = [prompt]

    if image_bytes:
        contents.append(
            types.Part.from_bytes(
                data=image_bytes,
                mime_type=mime_type
            )
        )

    result = gemini_client.models.generate_content(
        model="gemini-3.5-flash-lite",
        contents=contents
    )

    if not result.text:
        raise RuntimeError("Gemini returned an empty response.")

    return result.text


# =====================================
# OPENAI AI
# =====================================

def ask_openai(prompt, image_bytes=None, mime_type=None):

    if not openai_client:
        raise RuntimeError("OpenAI API key not configured.")

    content = [
        {
            "type": "text",
            "text": prompt
        }
    ]

    if image_bytes:

        encoded = base64.b64encode(
            image_bytes
        ).decode("utf-8")

        content.append({
            "type": "image_url",
            "image_url": {
                "url": (
                    "data:" + mime_type
                    + ";base64," + encoded
                )
            }
        })

    response = openai_client.chat.completions.create(
        model="gpt-4.1-mini",
        messages=[
            {
                "role": "user",
                "content": content
            }
        ]
    )

    return response.choices[0].message.content


# =====================================
# GROQ AI
# =====================================

def ask_groq(prompt):

    if not groq_client:
        raise RuntimeError("Groq API key not configured.")

    response = groq_client.chat.completions.create(
        model="openai/gpt-oss-120b",
        messages=[
            {
                "role": "user",
                "content": prompt
            }
        ]
    )

    return response.choices[0].message.content


# =====================================
# OPENROUTER AI
# =====================================

def ask_openrouter(prompt, image_bytes=None, mime_type=None):

    if not openrouter_client:
        raise RuntimeError("OpenRouter API key not configured.")

    content = [
        {
            "type": "text",
            "text": prompt
        }
    ]

    if image_bytes:

        encoded = base64.b64encode(
            image_bytes
        ).decode("utf-8")

        content.append({
            "type": "image_url",
            "image_url": {
                "url": (
                    "data:" + mime_type
                    + ";base64," + encoded
                )
            }
        })

    response = openrouter_client.chat.completions.create(
        model="openai/gpt-4.1-mini",
        messages=[
            {
                "role": "user",
                "content": content
            }
        ]
    )

    return response.choices[0].message.content


# =====================================
# AI AUTOMATIC FALLBACK
# =====================================

def get_ai_response(prompt, image_bytes=None, mime_type=None):

    providers = [
        ("Gemini", lambda: ask_gemini(
            prompt, image_bytes, mime_type
        )),

        ("OpenAI", lambda: ask_openai(
            prompt, image_bytes, mime_type
        )),

        ("Groq", lambda: ask_groq(prompt)),

        ("OpenRouter", lambda: ask_openrouter(
            prompt, image_bytes, mime_type
        ))
    ]

    errors = []

    for provider_name, provider_function in providers:

        if provider_name == "Groq" and image_bytes:
            continue

        try:
            print("Trying AI Provider:", provider_name)

            start_time = time.time()

            answer = provider_function()

            elapsed = round(time.time() - start_time, 2)

            if answer and answer.strip():
                print("AI Response Provider:", provider_name)
                print("Response Time:", elapsed, "seconds")
                return answer.strip()

            errors.append(provider_name + ": Empty response")

        except Exception as error:
            print(provider_name, "ERROR:", error)
            errors.append(provider_name + ": " + str(error))

    raise RuntimeError(
        "All AI providers failed. " + " | ".join(errors)
    )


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
                + str(SESSION_DAYS * 86400)
            )

            if secure:
                cookie_header += "; Secure"

            self.send_header("Set-Cookie", cookie_header)

        self.end_headers()
        self.wfile.write(response)

    # =================================
    # READ JSON
    # =================================

    def read_json(self, maximum_size=MAX_REQUEST_SIZE):

        try:
            length = int(self.headers.get("Content-Length", 0))
        except (TypeError, ValueError):
            raise ValueError("Invalid request size")

        if length <= 0 or length > maximum_size:
            raise ValueError("Invalid request size.")

        raw_data = self.rfile.read(length)

        if len(raw_data) != length:
            raise ValueError("Incomplete request.")

        return json.loads(raw_data.decode("utf-8"))

    # =================================
    # STATIC FILE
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

        elif path == "/vaibhav-logo.png":

            self.send_file(
                "vaibhav-logo.png",
                "image/png"
            )

        elif path == "/VAIBHAV_AI.apk":

            self.send_file(
                "VAIBHAV_AI.apk",
                "application/vnd.android.package-archive"
            )

        elif path == "/api/me":

            user = get_logged_in_user(self)

            if not user:
                self.send_json({"loggedIn": False}, 401)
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
                        "chat_id": row[0],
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

            if isinstance(data, dict) and isinstance(data.get("chats"), list):
                chats = data["chats"]

            elif isinstance(data, dict):
                chats = [data]

            else:
                chats = []
            if isinstance(data, dict) and isinstance(data.get("chats"), list):
                chats = data["chats"]

            elif isinstance(data, dict):
                chats = [data]

            else:
                chats = []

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

                        if not chat_id or not isinstance(messages, list):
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

            self.send_json({"success": True})

        except Exception as error:

            print("SAVE CHATS ERROR:", error)

            self.send_json({
                "error": "Could not save chat history."
            }, 500)

    # =================================
    # DEVELOPER QUESTION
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

            # DEVELOPER ANSWER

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

            # CREATE PROMPT

            prompt = create_prompt(question, history)

            image_bytes = None
            mime_type = None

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


            # AI RESPONSE

            reply = get_ai_response(
                prompt,
                image_bytes,
                mime_type
            )

            self.send_json({
                "reply": reply
            })

        except Exception as error:

            print("CHAT ERROR:", error)

            self.send_json({
                "error": "AI response failed. Please try again."
            }, 500)

    # =================================
    # AI IMAGE GENERATOR
    # =================================

    def handle_generate_image(self):

        user = get_logged_in_user(self)

        if not user:
            self.send_json({
                "success": False,
                "error": "Please login first."
            }, 401)
            return

        if not CLOUDFLARE_API_TOKEN or not CLOUDFLARE_ACCOUNT_ID:
            self.send_json({
                "success": False,
                "error": "Cloudflare API is not configured."
            }, 503)
            return

        try:

            data = self.read_json(64 * 1024)

            prompt = data.get("prompt", "")

            if not isinstance(prompt, str) or not prompt.strip():
                self.send_json({
                    "success": False,
                    "error": "Please enter an image prompt."
                }, 400)
                return

            prompt = prompt.strip()

            if len(prompt) > 2048:
                self.send_json({
                    "success": False,
                    "error": "Prompt is too long."
                }, 400)
                return

            ip = self.client_address[0]
            now = time.time()

            recent = [
                t for t in request_log.get("image:" + ip, [])
                if now - t < 60
            ]

            if len(recent) >= 3:
                self.send_json({
                    "success": False,
                    "error": "Please wait before generating another image."
                }, 429)
                return

            recent.append(now)
            request_log["image:" + ip] = recent

            api_url = (
                "https://api.cloudflare.com/client/v4/accounts/"
                + CLOUDFLARE_ACCOUNT_ID
                + "/ai/run/@cf/black-forest-labs/flux-1-schnell"
            )

            payload = json.dumps({
                "prompt": prompt,
                "steps": 4
            }).encode("utf-8")

            request = urllib.request.Request(
                api_url,
                data=payload,
                headers={
                    "Authorization": "Bearer " + CLOUDFLARE_API_TOKEN,
                    "Content-Type": "application/json"
                },
                method="POST"
            )

            with urllib.request.urlopen(request, timeout=90) as response:
                result = json.loads(response.read().decode("utf-8"))

            image_base64 = result.get("result", {}).get("image")

            if not result.get("success") or not image_base64:
                raise RuntimeError("Image generation failed.")

            self.send_json({
                "success": True,
                "image": "data:image/jpeg;base64," + image_base64
            })

        except Exception as error:

            print("IMAGE GENERATION ERROR:", str(error))

            self.send_json({
                "success": False,
                "error": "Image generation failed. Please try again."
            }, 500)
    # =================================
    # POST REQUEST
    # =================================

    def do_POST(self):

        path = urlparse(self.path).path

        if self.path == "/api/feedback":
            smtp_stage = "starting"

            try:
                user = get_logged_in_user(self)

                if not user:
                    self.send_json({"error": "Login required"}, 401)
                    return

                length = int(self.headers.get("Content-Length", 0))
                data = json.loads(self.rfile.read(length))

                feedback_type = data.get("type", "")
                reason = data.get("reason", "")
                response_text = data.get("response", "")

                if feedback_type not in ["like", "dislike"]:
                    self.send_json({"error": "Invalid feedback"}, 400)
                    return

                msg = EmailMessage()
                msg["Subject"] = f"VAIBHAV AI Feedback: {feedback_type}"
                msg["From"] = os.environ["FEEDBACK_EMAIL"]
                msg["To"] = "ddgss4tywrgtrrrr@gmail.com"

                msg.set_content(
                    f"Feedback: {feedback_type}\n"
                    f"Reason: {reason}\n"
                    f"AI Response: {response_text[:3000]}"
                )

                smtp_stage = "connecting"

                with smtplib.SMTP("smtp.gmail.com", 587, timeout=30) as smtp:
                    smtp_stage = "starting TLS"
                    smtp.ehlo()
                    smtp.starttls()
                    smtp.ehlo()

                    smtp_stage = "logging in"
                    smtp.login(
                        os.environ["FEEDBACK_EMAIL"],
                        os.environ["FEEDBACK_APP_PASSWORD"]
                    )

                    smtp_stage = "sending email"
                    smtp.send_message(msg)

                print("FEEDBACK EMAIL SENT")
                self.send_json({"success": True})

            except Exception as e:
                print("FEEDBACK ERROR AT:", smtp_stage)
                print("FEEDBACK ERROR:", repr(e))
                self.send_json({"error": "Email sending failed"}, 500)

            return

        if path == "/login":
            self.handle_google_login()

        elif path == "/logout":
            self.handle_logout()

        elif path == "/api/chats":
            self.handle_save_chats()

        elif path == "/chat":
            self.handle_chat()

        elif path == "/api/generate-image":
            self.handle_generate_image()

        else:
            self.send_json({
                "error": "Invalid endpoint."
            }, 404)

    # =================================
    # LOGOUT
    # =================================

    def handle_logout(self):

        cookie = (
            "vaibhav_session=; "
            "HttpOnly; SameSite=Lax; Max-Age=0; Path=/"
        )

        if self.headers.get("X-Forwarded-Proto") == "https":
            cookie += "; Secure"

        self.send_response(200)
        self.send_header(
            "Content-Type",
            "application/json; charset=utf-8"
        )
        self.send_header("Set-Cookie", cookie)
        self.end_headers()

        self.wfile.write(json.dumps({
            "success": True,
            "message": "Logged out successfully"
        }).encode("utf-8"))

    # =================================
    # OPTIONS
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
print("Gemini:", bool(GEMINI_API_KEY))
print("OpenAI:", bool(OPENAI_API_KEY))
print("Groq:", bool(GROQ_API_KEY))
print("OpenRouter:", bool(OPENROUTER_API_KEY))
print("Maximum image size: 20 MB")

print("Stop server: CTRL + C")

server = ThreadingHTTPServer(
    ("0.0.0.0", PORT),
    VAIBHAVHandler
)

server.serve_forever()