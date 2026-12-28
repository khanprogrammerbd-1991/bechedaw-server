import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { GoogleGenAI } from "@google/genai";
import { getDB } from "../../config/db.js";

const router = Router();

// Stricter rate limit for AI chat to prevent spam & API abuse
const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many AI requests. Please wait a minute and try again.",
  },
});

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

async function handleAiRequest(req, res) {
  try {
    const rawMessage = req.body?.message || req.body?.query || req.body?.prompt;

    if (!rawMessage || typeof rawMessage !== "string" || !rawMessage.trim()) {
      return res.status(400).json({
        success: false,
        message: "Message is required.",
      });
    }

    const cleanMessage = rawMessage.trim();
    if (cleanMessage.length > 500) {
      return res.status(400).json({
        success: false,
        message: "Message must be 500 characters or fewer.",
      });
    }

    const db = getDB();
    const listings = await db
      .collection("listings")
      .find(
        { status: "approved" },
        {
          projection: {
            _id: 1,
            title: 1,
            price: 1,
            condition: 1,
            location: 1,
          },
        }
      )
      .sort({ createdAt: -1 })
      .limit(20)
      .toArray();

    const catalogContext = listings.length
      ? listings
          .map(
            (item) =>
              `- ${item.title} | Price: ${item.price} BDT | Condition: ${item.condition} | Location: ${item.location} | ID: ${item._id}`
          )
          .join("\n")
      : "No approved listings are currently available.";

    const systemInstruction = `You are "Bechedaw Assistant", a helpful AI shopping assistant for Bechedaw.com (a pre-owned goods marketplace in Bangladesh).
Rules:
1. Recommend ONLY from the real approved listings provided below.
2. NEVER invent listings, prices, discounts, or availability.
3. Keep answers short, friendly, and clear.
4. You can explain buying, selling (requires admin approval), Stripe payments, and reviews (allowed after delivery).

Current Approved Listings:
${catalogContext}`;

    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: cleanMessage,
      config: {
        systemInstruction,
      },
    });

    res.status(200).json({
      success: true,
      reply: response.text || "Sorry, I could not generate a response right now.",
    });
  } catch (error) {
    console.error("Gemini AI Error:", error.message);
    res.status(502).json({
      success: false,
      message: "AI Assistant is temporarily unavailable. Please try again.",
    });
  }
}

// Public: conversational AI shopping assistant grounded in real listings
router.post("/chat", aiLimiter, handleAiRequest);
router.post("/recommend", aiLimiter, handleAiRequest);

export default router;
