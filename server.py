
from http.server import BaseHTTPRequestHandler, HTTPServer
from google import genai
import os
import json
import time
from google.oauth2 import id_token
from google.auth.transport import requests


API_KEY = os.environ.get("GEMINI_API_KEY")

GOOGLE_CLIENT_ID = "640751577970-9e7ar3rtqli840hkbc3t4lgs49tea0g6.apps.googleusercontent.com"
if not API_KEY:
    raise ValueError("GEMINI_API_KEY not found!")

client = genai.Client(api_key=API_KEY)
request_log = {}


class VAIBHAVHandler(BaseHTTPRequestHandler):

    def send_json(self, data, status=200):
        response = json.dumps(data).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
        self.end_headers()
        self.wfile.write(response)

    def do_OPTIONS(self):
        self.send_json({})

    def do_GET(self):
        if self.path == "/":
            try:
                with open("index.html", "rb") as file:
                    page = file.read()

                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.end_headers()
                self.wfile.write(page)

            except FileNotFoundError:
                self.send_error(404, "index.html not found")

        elif self.path == "/style.css":
            self.send_file("style.css", "text/css")

        elif self.path == "/script.js":
            self.send_file("script.js", "application/javascript")

        else:
            self.send_error(404)

    def send_file(self, filename, content_type):
        try:
            with open(filename, "rb") as file:
                content = file.read()

            self.send_response(200)
            self.send_header("Content-Type", content_type)
            self.end_headers()
            self.wfile.write(content)

        except FileNotFoundError:
            self.send_error(404, filename + " not found")
    def handle_google_login(self):
        try:
            length = int(self.headers.get("Content-Length", 0))

            if length <= 0 or length > 16 * 1024:
                self.send_json({"success": False}, 413)
                return

            data = json.loads(self.rfile.read(length))
            credential = data.get("credential")

            if not isinstance(credential, str) or not credential:
                self.send_json({"success": False}, 400)
                return

            user = id_token.verify_oauth2_token(
                credential,
                requests.Request(),
                GOOGLE_CLIENT_ID
            )

            self.send_json({
                "success": True,
                "name": user.get("name", "User")
            })

        except Exception as error:
            print("GOOGLE LOGIN ERROR:", error)
            self.send_json({"success": False}, 401)
    def do_POST(self):
        if self.path == "/login":
            self.handle_google_login()
            return

        if self.path != "/chat":
            self.send_json({"error": "Invalid endpoint"}, 404)
            return
        now = time.time()
        ip = self.client_address[0]

        requests = [
            t for t in request_log.get(ip, [])
            if now - t < 60
        ]

        if len(requests) >= 10:
            self.send_json({"error": "Too many requests. Please wait."}, 429)
            return

        requests.append(now)
        request_log[ip] = requests

        try:
            length = int(self.headers.get("Content-Length", 0))
            if length <= 0 or length > 16 * 1024:
                self.send_json({"error": "Invalid request size"}, 413)
                return
            data = json.loads(self.rfile.read(length))

            raw_question = data.get("message", "")

            if not isinstance(raw_question, str):
                self.send_json({"error": "Message must be text"}, 400)
                return

            question = raw_question.strip()
            history = data.get("history", [])

            if not question:
                self.send_json({"error": "Empty message"}, 400)
                return
            
            if len(question) > 2000:
                self.send_json({"error": "Message is too long. Maximum 2000 characters."}, 400)
                return
            conversation = []

            for item in history:
                role = item.get("role")
                text = item.get("text", "")

                if role in ("user", "assistant") and text:
                    speaker = "User" if role == "user" else "VAIBHAV AI"
                    conversation.append(speaker + ": " + text)

            conversation.append("User: " + question)

            prompt = (
                "You are VAIBHAV AI, a helpful personal AI assistant. "
                "Answer clearly in the language used by the user.\n\n"
                + "\n".join(conversation)
            )

            result = client.models.generate_content(
                model="gemini-3.5-flash-lite",
                contents=prompt
            )

            self.send_json({"reply": result.text or "No response received."})

        except Exception as error:
            self.send_json({"error": str(error)}, 500)


PORT = int(os.environ.get("PORT", 8000))

print("===================================")
print("       VAIBHAV AI SERVER")
print("===================================")
print(f"Server running on port: {PORT}")
print("Stop server: CTRL + C")

server = HTTPServer(("0.0.0.0", PORT), VAIBHAVHandler)
server.serve_forever()


