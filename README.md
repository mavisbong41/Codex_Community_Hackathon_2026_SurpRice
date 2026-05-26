# 🌾 SurpRice
<p align="center">
  <img src="https://github.com/WONGZIQI0212/vhack2026-surpRice/blob/main/src/assets/SurpRice_logo.svg" width="200" hspace="20">
</p>

## Table of Contents
- [Case Study & Problem Statement](#case-study--problem-statement-)
- [Problem Statement](#-problem-statement-)
- [Introduction](#introduction-)
- [Core Features](#core-features-)
- [Technical Stack](#technical-stack-)
- [Installation](#installation-)
- [Project Structure](#project-structure)
- [System Architecture](#system-architecture-)
- [Demo Video](#demo-video-)
- [Documentation](#documentation-)
- [Future Improvements & Expansion](#-future-improvements--expansion)
- [Contributors](#contributors-)
---

## Case Study & Problem Statement :mag_right:
**Case Study:** Varsity Hackathon 2026 — Case Study 1: Predictive Maintenance for SME Resilience (SDG 9)

---

# 📌 Problem Statement 🔍

## Background

Across ASEAN, SMEs form the backbone of the economy, especially in manufacturing sectors. However, many factories still rely on **reactive or time-based maintenance**, leading to inefficiencies and unexpected disruptions.

---

## Key Challenges

### ⚠️ 1. High Cost of Downtime

Unplanned machine failures can lead to:

* Significant revenue loss
* Reduced productivity
* Expensive recovery and repair costs

In manufacturing, downtime can cost **up to hundreds of millions annually**, making it a critical business risk.

---

### 📉 2. Limited Resources in SMEs

* SMEs operate with **tight budgets and manpower constraints**
* Lack of access to advanced monitoring and analytics tools
* Difficulty in making data-driven operational decisions

---

### 📊 3. Data Without Intelligence

* Factories already collect sensor data (temperature, vibration, load)
* However, this data is often:

  * Fragmented
  * Underutilized
  * Not translated into actionable insights

---

### ⏱️ 4. Reactive Maintenance Approach

* Problems are only detected **after failure occurs**
* Preventive maintenance may replace components too early
* Leads to unnecessary cost and downtime

---

## 🎯 Problem Summary

SMEs lack an intelligent system that can **predict machine failures early, visualize factory operations clearly, and support proactive decision-making.**

---


---

## Introduction :mega:
**SurpRice** is a full-stack Factory Intelligence & Predictive Maintenance Platform that helps SMEs understand and run their production lines. The current build combines a React dashboard, SQLite telemetry database, FastAPI backend, live sensor-stream simulator, trained RUL regression model, lightweight local 3D factory twin, and parameterized planning simulators.

Our mission is to eliminate the “black box” of machine health and turn operations into a strategic advantage. The app demonstrates the operator workflow end to end: ingest telemetry, run model-backed RUL inference, locate anomalies visually, schedule maintenance, and simulate future scenarios such as adding a new machine or handling demand spikes.

> Dataset scope: the training script supports NASA CMAPSS FD001 from `backend/data/CMAPSSData.zip`; when that official zip is unavailable locally, it clearly falls back to a generated noisy SME degradation benchmark. The app also includes a live sensor-stream simulator that continuously inserts telemetry into SQLite and refreshes RUL predictions.

---

## Core Features :star2:

### 1. Sensor Monitoring Digital Twin 🖥️🏭
- **Lightweight 3D Visual Mapping** – Backend telemetry and machine status are mapped onto a local factory twin without external Spline model links.  
- **Spatial Issue Identification** – Problems are shown exactly *where* they occur, not just in a table.  
- **In‑Scene Alerts** – Critical anomalies appear as visual pulses or glowing zones inside the 3D environment.  
- *“You don’t read the factory — you see it, live.”*

### 2. Intelligent Production & Resource Optimizer ⚙️📊
Turn operational data into strategic insight. Instantly see the trade‑offs between **cost, risk, and output** with six pre‑built simulation scenarios:

| Scenario       | Purpose                              |
|----------------|--------------------------------------|
| ⚡ Max Speed    | Hit tight deadlines                  |
| 💰 Economic    | Minimize operating cost               |
| ⚖️ Balanced    | Default, risk‑aware production       |
| 🕐 Overtime    | Extra output when demand surges      |
| 📉 Lean        | Reduce waste, maximize efficiency     |
| 🚀 Surge Mode  | Extreme demand handling (emergency)   |

Each scenario updates the 3D twin and KPIs in real time, letting managers explore “what if” without touching a single machine.

### 3. Operations Advisory Prototype 🧠➕
- **Model-Backed RUL Detection** – FastAPI runs a trained GradientBoostingRegressor over temporal features to estimate remaining useful life.
- **Actionable Steps** – Tells you *what* to maintain and *when*.
- **Cost & Downtime Savings** – Shift from reactive to **proactive** maintenance.
- **Decision Support** – Not just data; the interface recommends the next operational action.
- *“Fix it before it fails.”*

### 4. Parameterized Machine Impact Simulator 📈🤖
- **Zero‑Risk Decision Testing** – Simulate the impact of adding a new machine before investing a single dollar.  
- **Live 3D Preview** – The new machine appears instantly in the lightweight local twin, so you see exactly how it fits into your layout.  
- **Instant Feedback Sliders** – Adjust parameters and watch cost, capacity, and risk change in real time.  
- *“Every decision is tested before it becomes a risk.”*

### 5. Anomaly Diagnostics Engine 🚨🔍
- **Real‑Time Detection** – Continuously monitors API telemetry or the local sensor-stream simulator to spot deviations as they happen.
- **Full Breakdown** – For every anomaly, the system tells you:
  - **When & Where** it started
  - **Which metric** is affected (temperature, vibration, load)
  - **Severity level** (Warning vs. Critical)
- **Multi‑Channel Alerts**:
  - 3D pulse rings around the affected machine
  - Highlighted rows in data tables
  - Dedicated anomaly modal with detailed analysis
- *“We don’t just detect failures — we explain them.”*

---

## Technical Stack :computer:
- **Frontend**  
  - React + Vite  
  - JavaScript  
- **Backend & Database**
  - FastAPI
  - SQLite
  - Python repository/service layer
- **Machine Learning**
  - scikit-learn GradientBoostingRegressor
  - Persisted `backend/models/rul_regressor.joblib`
  - NASA CMAPSS FD001 parser when `backend/data/CMAPSSData.zip` is present
  - Temporal feature engineering for vibration, temperature, load, energy and anomalies
- **Sensor Stream**
  - `backend/sensor_stream.py` inserts live telemetry packets into SQLite
  - Each batch refreshes model-backed predictions through the repository layer
- **3D Visualization**  
  - Local React + CSS 3D factory twin  
- **Simulation Layer**  
  - Parameterized JavaScript calculators for planning and machine-impact what-if analysis

---

## Installation 🔗
```bash
git clone https://github.com/WONGZIQI0212/vhack2026-surpRice.git
cd vhack2026-surpRice
npm install
npm run model:train
npm run db:seed
npm run backend
npm run sensor:stream
npm run dev
```

Backend API docs run at `http://127.0.0.1:8000/docs`. The model status endpoint is `http://127.0.0.1:8000/api/model`.
---
## Project Structure
```bash
vhack2026-surpRice/
├── public/
│   ├── vite.svg
├── backend/
│   ├── app/                  # FastAPI routes, database access, ML inference
│   ├── data/                 # SQLite database and optional CMAPSSData.zip
│   ├── models/               # Persisted trained RUL model
│   ├── seed.py               # Seed telemetry + predictions
│   ├── sensor_stream.py      # Simulated live IoT stream into SQLite
│   ├── train_model.py        # Trains GradientBoostingRegressor
│   └── requirements.txt
├── src/
│   ├── assets/               # Logo, images
│   ├── components/           # Reusable UI
│   │   ├── dashboard/
│   │   ├── layout/
│   │   ├── stage/
│   │   └── ui/
│   ├── context/              # AnomalyContext
│   ├── data/                 # Legacy demo data for non-dashboard modules
│   ├── hooks/                # useAnomalyMode, etc.
│   ├── pages/                # Dashboard, AIAdvisor, Maintenance, ...
│   ├── styles/               # Global styles, theme
│   ├── App.css
│   ├── App.jsx
│   ├── LoginPage.jsx
│   ├── WelcomePage.jsx
│   ├── index.css
│   └── main.jsx
├── .gitignore
├── README.md
├── eslint.config.js
├── index.html
├── package-lock.json
├── package.json
└── vite.config.js
```
---
## System Architecture 🪜

![SurpRice System Architecture](https://github.com/WONGZIQI0212/vhack2026-surpRice/raw/main/src/assets/SystemArchitecture.png)

---
# Video Presentation 🎥

Watch the video here:

🔗 **YouTube Link**
[(Link)](https://youtu.be/YDNeKUU__J0)

---

# Documentation 📄

📊 **Presentation Slides**
[(Slide Link)](https://www.canva.com/design/DAHEWY3j95c/reX1Q1pJJnlxOXl0sT6FdA/edit?utm_content=DAHEWY3j95c&utm_campaign=designshare&utm_medium=link2&utm_source=sharebutton)

---
# 🚀 Future Improvements & Expansion

## 🔧 1. Edge AI & Model Integration

* Add an **Edge AI** component so anomaly checks can continue locally during poor internet connectivity
* Improve the **Remaining Useful Life (RUL)** and anomaly models

  * Use public datasets (e.g., NASA CMAPSS)
  * Incorporate real factory data for higher accuracy
  * Evaluate noise handling, missing sensor values, and false-positive rates
* Improve prediction reliability and scalability

---

## ⚙️ 2. Smart Operational Ecosystem

* **Automated Spare-Parts Marketplace**

  * Trigger part ordering when RUL falls below threshold
* **Mobile Application**

  * Real-time alerts and on-the-go approvals
* **Multi-Language Support**

  * Bahasa Melayu, Thai, Vietnamese
  * Improve accessibility for regional SMEs
* **Curated Sensor Starter Kits**

  * Pre-configured vibration, current, temperature, and load sensors for common SME machinery
  * Installation templates for rice mills, conveyors, huskers, and milling lines

---

## 📈 3. Scalable Product Expansion

* Expand deployment across SMEs in Southeast Asia
* Integrate with existing factory systems (ERP / IoT platforms)
* Enable opt-in community benchmarking so SMEs can compare machine efficiency and health score against industry averages

---

## 🌏 Vision

To become the **default “factory intelligence” layer** for SMEs across Southeast Asia — transforming factories from reactive operations into **predictive, data-driven ecosystems.**

---

## Contributors 👩🏼‍💻
- Team **TBC**

      🙋🏻‍♀️Bong Zi Shan
      🙆🏻‍♀️Loh Su Ting
      🧏🏻‍♀️Wong Jia Hui
      💁🏻‍♀️Wong Zi Qi
