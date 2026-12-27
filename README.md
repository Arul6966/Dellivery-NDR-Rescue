# 🚚 Dellivery NDR Rescue

### AI-Powered Delivery Recovery Platform

## 📌 About the Project

Dellivery NDR Rescue is an AI-powered platform that helps logistics companies recover failed deliveries and reduce Return to Origin (RTO).

It uses Google Gemini AI to communicate with customers, understand delivery issues, collect updated addresses, and schedule another delivery attempt.

## ✨ Features

- AI-powered customer conversations.
- English, Hindi, Hinglish and Tamil support.
- WhatsApp-style chat interface.
- NDR shipment management.
- Automatic delivery rescheduling.
- Address correction and validation.
- Real-time TMS integration.
- Human operator takeover.
- Shipment tracking&#x20;
- and timeline.
- Analytics dashboard.
- AI evaluation system.
- 3D animated dashboard.

## 🛠️ Technologies Used

**Frontend:**

- HTML
- CSS
- JavaScript
- Three.js
- GSAP
- Chart.js

**Backend:**

- Java 21
- Spring Boot
- Spring Security
- Maven

**Database:**

- MongoDB

**AI:**

- Google Gemini API

## 🏗️ Architecture

Customer → Frontend → Spring Boot → Gemini AI → TMS → MongoDB

## ⚙️ Installation

1. Clone the repository:

```bash
git clone https://github.com/YOUR_USERNAME/dellivery-ndr-rescue.git
```

2. Open the project in VS Code.

3. Configure MongoDB and environment variables.

4. Start the backend:

```bash
cd backend
mvn spring-boot:run
```

5. Start the frontend using VS Code Live Server.

6. Open the application in your browser.

## 🔐 Environment Variables

```env
MONGODB_URI=
GEMINI_API_KEY=
GEMINI_MODEL=
TMS_BASE_URL=
TMS_API_KEY=
ENABLE_EVAL_ENDPOINTS=true
FRONTEND_ORIGIN=
```

Never upload API keys or `.env` files to GitHub.

## 🎯 Project Goal

- Reduce failed deliveries.
- Reduce RTO rates.
- Improve customer experience.
- Automate delivery recovery.
- Reduce manual operational work.

## 👨‍💻 Developer

**Arulkumaar K**

B.E. Computer Science and Engineering

- GitHub: [https://github.com/Arul6966](https://github.com/Arul6966)
- LinkedIn: [https://linkedin.com/in/arulkumaar-k-25a361264](https://linkedin.com/in/arulkumaar-k-25a361264)

## 🏆 Challenge

India AI Open – Forward Deployed Engineer Challenge

---

**Built with Java, Spring Boot, MongoDB and Google Gemini AI.**
