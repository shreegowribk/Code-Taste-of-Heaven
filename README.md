# Code Taste of Heaven

Cloud kitchen online ordering web application and private kitchen dashboard for **Code Taste of Heaven** (Bengaluru).

## Live Links (24/7 Render Cloud Server)

- **Live Storefront:** https://code-taste-of-heaven.onrender.com
- **Admin Portal (Password Protected):** https://code-taste-of-heaven.onrender.com/admin

## Deploy 24/7 to Render

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/shreegowribk/Code-Taste-of-Heaven)

Clicking **Deploy to Render** above opens Render with this repository's [`render.yaml`](./render.yaml) Blueprint pre-loaded. Sign in with GitHub and click **Deploy Blueprint**.

## Features

- **Customer OTP Gate & Order History:** Passwordless phone-number OTP sign-in with Fast2SMS / Twilio / MSG91 / Webhook SMS gateway support, order history tracking, and 1-click reorder.
- **Menu & Customization:** Category filtering, spice level selection, add-ons, and cart drawer with live INR totals.
- **UPI QR Checkout & Map Pinning:** Dynamic Google Pay / PhonePe UPI QR generation, UTR verification option, GPS / map address picker, and alternate phone support.
- **Kitchen Admin (`/admin`):** Separate portal for menu management, real-time SSE order alerts, WhatsApp order notifications, UPI payment setup, and SMS OTP gateway configuration.

## Run Locally

```bash
npm start
```

Server starts at `http://localhost:8095` (`GET /healthz` for health checks).
