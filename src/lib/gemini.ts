import { GoogleGenAI, Type } from '@google/genai';
import { db } from '../db/index.ts';
import { aiUsageLogs } from '../db/schema.ts';

function getClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function logAiUsage(
  serviceName: string,
  actorRole: string,
  promptSummary: string,
  status: 'success' | 'error',
  latencyMs: number
) {
  try {
    await db.insert(aiUsageLogs).values({
      serviceName,
      actorRole,
      promptSummary: promptSummary.slice(0, 240),
      status,
      latencyMs,
    });
  } catch (err) {
    console.error('AI usage log insert failed:', err);
  }
}

export interface AssistantCatalogContext {
  restaurants: {
    id: number;
    name: string;
    area: string;
    rating: number;
    deliveryFee: number;
    avgPrepTimeMins: number;
    cuisines: string[];
    discountLabel: string | null;
  }[];
  items: {
    id: number;
    restaurantId: number;
    restaurantName: string;
    name: string;
    description: string;
    price: number;
    isVeg: boolean;
    isTrending: boolean;
  }[];
  coupons: { code: string; title: string; minOrderAmount: number }[];
  userLocation: string;
  orderHistorySummary: string;
}

export async function runFoodAssistant(query: string, context: AssistantCatalogContext) {
  const started = Date.now();
  try {
    // STRICT AI DATA POLICY: Never fabricate restaurants, dishes, prices, or locations.
    if (context.restaurants.length === 0 || context.items.length === 0) {
      return {
        reply:
          'There are currently no verified Food Express partner menus active in the database. Per Food Express data integrity policy, AI will never invent fictional restaurants, dishes, or prices. Use the Nearby Real Places section powered by Google Maps to explore real restaurants near you, or ask an Admin to onboard and verify a partner restaurant.',
        recommendedItemIds: [],
        recommendedRestaurantIds: [],
        suggestedCouponCode: '',
        isAiGenerated: true,
        dataPolicyNote: 'AI recommendations strictly reference verified partner database records only.',
      };
    }

    const ai = getClient();

    const systemInstruction = `You are the Food Express AI Food Concierge (prices in BDT ৳).
STRICT DATA INTEGRITY POLICY:
- ONLY recommend verified partner restaurants and dishes that exist in the provided LIVE_CATALOG JSON.
- NEVER fabricate, invent, or guess restaurant names, menus, prices, ratings, addresses, or GPS coordinates.
- If no item in LIVE_CATALOG matches the customer request, explicitly state that no verified partner currently lists that item.
- Clearly frame your suggestions as AI-generated recommendations based on verified partner menu data.
Return structured JSON matching the schema.`;

    const prompt = `Customer Query: "${query}"
Customer Location: ${context.userLocation}
Recent Order History: ${context.orderHistorySummary || 'None yet'}

VERIFIED_LIVE_CATALOG:
${JSON.stringify({
  restaurants: context.restaurants,
  items: context.items,
  coupons: context.coupons,
})}`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            reply: {
              type: Type.STRING,
              description: 'Helpful conversational recommendation referencing ONLY exact verified catalog dishes and BDT prices.',
            },
            recommendedItemIds: {
              type: Type.ARRAY,
              items: { type: Type.INTEGER },
              description: 'Up to 4 matching food item IDs from VERIFIED_LIVE_CATALOG.',
            },
            recommendedRestaurantIds: {
              type: Type.ARRAY,
              items: { type: Type.INTEGER },
              description: 'Up to 3 matching restaurant IDs from VERIFIED_LIVE_CATALOG.',
            },
            suggestedCouponCode: {
              type: Type.STRING,
              description: 'Relevant active coupon code from VERIFIED_LIVE_CATALOG if applicable, else empty string.',
            },
          },
          required: ['reply', 'recommendedItemIds', 'recommendedRestaurantIds'],
        },
      },
    });

    const text = (response.text ?? '{}').trim();
    const parsed = JSON.parse(text) as {
      reply: string;
      recommendedItemIds: number[];
      recommendedRestaurantIds: number[];
      suggestedCouponCode?: string;
    };
    const validItemIds = new Set(context.items.map((i) => i.id));
    const validRestIds = new Set(context.restaurants.map((r) => r.id));
    await logAiUsage('food_assistant', 'customer', query, 'success', Date.now() - started);
    return {
      ...parsed,
      recommendedItemIds: (parsed.recommendedItemIds || []).filter((id) => validItemIds.has(id)),
      recommendedRestaurantIds: (parsed.recommendedRestaurantIds || []).filter((id) => validRestIds.has(id)),
      isAiGenerated: true,
      dataPolicyNote: 'AI recommendation strictly grounded in verified Food Express partner catalog records.',
    };
  } catch (err) {
    await logAiUsage('food_assistant', 'customer', query, 'error', Date.now() - started);
    throw err;
  }
}

export async function runVisualFoodSearch(
  imageBase64: string,
  mimeType: string,
  catalog: {
    restaurants: { id: number; name: string; area: string; cuisines: string[] }[];
    items: { id: number; restaurantId: number; restaurantName: string; name: string; description: string; price: number }[];
  },
  userNote?: string
) {
  const started = Date.now();
  try {
    const ai = getClient();
    const cleanBase64 = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
    const hasCatalog = catalog.restaurants.length > 0 && catalog.items.length > 0;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [
        {
          inlineData: {
            data: cleanBase64,
            mimeType: mimeType || 'image/jpeg',
          },
        },
        {
          text: `Identify the food or dish shown in this photo${userNote ? ` (Customer note: ${userNote})` : ''}.
STRICT DATA POLICY:
${
  hasCatalog
    ? `Match ONLY against real verified dishes and restaurants in this VERIFIED_LIVE_CATALOG JSON. Never invent dishes, restaurants, or prices. If no exact dish exists, return empty arrays or only genuine close matches from VERIFIED_LIVE_CATALOG.`
    : `There are currently 0 verified partner restaurants in the catalog. Identify the dish visually, return empty matchedItemIds [] and matchedRestaurantIds [], and honestly explain that no verified Food Express partner menus are active yet.`
}
VERIFIED_LIVE_CATALOG: ${JSON.stringify(catalog)}`,
        },
      ],
      config: {
        systemInstruction:
          'You are the Food Express Visual Food Search AI. Recognize dishes accurately and strictly map ONLY to real verified catalog items. Never fabricate restaurants or prices.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            detectedDish: { type: Type.STRING },
            detectedCuisine: { type: Type.STRING },
            confidence: { type: Type.STRING },
            explanation: { type: Type.STRING },
            matchedItemIds: {
              type: Type.ARRAY,
              items: { type: Type.INTEGER },
            },
            matchedRestaurantIds: {
              type: Type.ARRAY,
              items: { type: Type.INTEGER },
            },
          },
          required: ['detectedDish', 'detectedCuisine', 'confidence', 'explanation', 'matchedItemIds', 'matchedRestaurantIds'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      detectedDish: string;
      detectedCuisine: string;
      confidence: string;
      explanation: string;
      matchedItemIds: number[];
      matchedRestaurantIds: number[];
    };
    const validItemIds = new Set(catalog.items.map((i) => i.id));
    const validRestIds = new Set(catalog.restaurants.map((r) => r.id));
    await logAiUsage('visual_food_search', 'customer', `Photo search: ${parsed.detectedDish}`, 'success', Date.now() - started);
    return {
      ...parsed,
      matchedItemIds: (parsed.matchedItemIds || []).filter((id) => validItemIds.has(id)),
      matchedRestaurantIds: (parsed.matchedRestaurantIds || []).filter((id) => validRestIds.has(id)),
      isAiGenerated: true,
    };
  } catch (err) {
    await logAiUsage('visual_food_search', 'customer', 'Photo search failed', 'error', Date.now() - started);
    throw err;
  }
}

export async function runRestaurantBusinessAnalyst(data: {
  restaurantName: string;
  rating: number;
  commissionRate: number;
  menuItems: { name: string; price: number; isAvailable: boolean; isTrending: boolean; unitsSold: number }[];
  totalOrders: number;
  cancelledOrders: number;
  totalRevenue: number;
  peakHoursSummary: string;
  inventoryAlerts: { ingredientName: string; stockQuantity: number; minStockLevel: number; wastageQuantity: number }[];
}) {
  const started = Date.now();
  try {
    const ai = getClient();
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Act as an AI Restaurant Business Analyst for ${data.restaurantName}. Analyze real metrics (in BDT) and give concrete, data-grounded operational and menu advice:\n${JSON.stringify(data)}`,
      config: {
        systemInstruction:
          'You are an executive restaurant profitability & operations analyst for Food Express. Cite exact item names and BDT numbers from the provided payload.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            executiveSummary: { type: Type.STRING },
            bestSellingAnalysis: { type: Type.STRING },
            slowMovingFixes: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            pricingAndMarginTips: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            inventoryAndWastageTips: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            peakHourStaffingAdvice: { type: Type.STRING },
          },
          required: [
            'executiveSummary',
            'bestSellingAnalysis',
            'slowMovingFixes',
            'pricingAndMarginTips',
            'inventoryAndWastageTips',
            'peakHourStaffingAdvice',
          ],
        },
      },
    });
    const parsed = JSON.parse((response.text ?? '{}').trim());
    await logAiUsage('restaurant_business_analyst', 'restaurant_owner', data.restaurantName, 'success', Date.now() - started);
    return parsed;
  } catch (err) {
    await logAiUsage('restaurant_business_analyst', 'restaurant_owner', data.restaurantName, 'error', Date.now() - started);
    throw err;
  }
}

export async function runReviewSentimentAnalyzer(data: {
  restaurantName: string;
  reviews: { rating: number; comment: string; reviewerName: string }[];
}) {
  const started = Date.now();
  try {
    const ai = getClient();
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Analyze customer reviews for ${data.restaurantName}. Categorize strengths and complaints across food quality, packaging, delivery, service, and rider behavior. Never recommend deleting genuine negative reviews.\nReviews:\n${JSON.stringify(data.reviews)}`,
      config: {
        systemInstruction:
          'You are an AI Customer Review & Sentiment Intelligence engine. Return structured, objective insights grounded strictly in the provided reviews.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            overallSentiment: { type: Type.STRING },
            sentimentScore: { type: Type.INTEGER },
            summary: { type: Type.STRING },
            praisedHighlights: { type: Type.ARRAY, items: { type: Type.STRING } },
            complaintCategories: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  category: { type: Type.STRING },
                  severity: { type: Type.STRING },
                  insight: { type: Type.STRING },
                },
                required: ['category', 'severity', 'insight'],
              },
            },
            improvementActions: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: [
            'overallSentiment',
            'sentimentScore',
            'summary',
            'praisedHighlights',
            'complaintCategories',
            'improvementActions',
          ],
        },
      },
    });
    const parsed = JSON.parse((response.text ?? '{}').trim());
    await logAiUsage('review_sentiment_analyzer', 'restaurant_owner', data.restaurantName, 'success', Date.now() - started);
    return parsed;
  } catch (err) {
    await logAiUsage('review_sentiment_analyzer', 'restaurant_owner', data.restaurantName, 'error', Date.now() - started);
    throw err;
  }
}

export async function runRestaurantInsights(data: {
  restaurantName: string;
  rating: number;
  commissionRate: number;
  menuItems: { name: string; price: number; isAvailable: boolean; isTrending: boolean }[];
  recentOrdersCount: number;
  totalRevenue: number;
}) {
  const started = Date.now();
  try {
    const ai = getClient();
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Analyze this Food Express partner restaurant and generate actionable menu optimization, demand forecast, and promo advice:\n${JSON.stringify(data)}`,
      config: {
        systemInstruction:
          'You are a restaurant revenue and menu optimization strategist for Food Express. Provide crisp, realistic, data-grounded advice in BDT.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING },
            demandForecast: { type: Type.STRING },
            menuRecommendations: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            suggestedPromo: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                code: { type: Type.STRING },
                rationale: { type: Type.STRING },
              },
              required: ['title', 'code', 'rationale'],
            },
          },
          required: ['summary', 'demandForecast', 'menuRecommendations', 'suggestedPromo'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    await logAiUsage('restaurant_insights', 'restaurant_owner', data.restaurantName, 'success', Date.now() - started);
    return parsed;
  } catch (err) {
    await logAiUsage('restaurant_insights', 'restaurant_owner', data.restaurantName, 'error', Date.now() - started);
    throw err;
  }
}

export async function runSupportCopilot(ticket: {
  subject: string;
  category: string;
  description: string;
  orderNumber?: string;
  orderTotal?: number;
}) {
  const started = Date.now();
  try {
    const ai = getClient();
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Draft a helpful, empathetic customer support response and refund recommendation for this Food Express ticket:\n${JSON.stringify(ticket)}`,
      config: {
        systemInstruction:
          'You are an experienced Customer Support Copilot for Food Express. Write clear, polite, concise responses and suggest fair resolution steps.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            draftReply: { type: Type.STRING },
            suggestedAction: { type: Type.STRING },
            suggestedPriority: { type: Type.STRING },
            recommendedRefundAmount: { type: Type.NUMBER },
          },
          required: ['draftReply', 'suggestedAction', 'suggestedPriority', 'recommendedRefundAmount'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    await logAiUsage('support_copilot', 'support', ticket.subject, 'success', Date.now() - started);
    return parsed;
  } catch (err) {
    await logAiUsage('support_copilot', 'support', ticket.subject, 'error', Date.now() - started);
    throw err;
  }
}

export async function runFraudAudit(
  ordersSnapshot: {
    orderNumber: string;
    customerName: string;
    totalAmount: number;
    paymentMethod: string;
    paymentStatus: string;
    status: string;
    deliveryArea: string;
  }[]
) {
  const started = Date.now();
  try {
    const ai = getClient();
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Evaluate these recent Food Express orders for suspicious anomalies, high-value COD risk, repeated cancellations, or coupon abuse. Provide explainable indicators only — never recommend automatic account suspension:\n${JSON.stringify(ordersSnapshot)}`,
      config: {
        systemInstruction:
          'You are a Fraud & Risk analyst for a food delivery marketplace. Return concise, explainable risk indicators for human admin review.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            overallStatus: { type: Type.STRING },
            summary: { type: Type.STRING },
            flaggedOrders: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  orderNumber: { type: Type.STRING },
                  riskLevel: { type: Type.STRING },
                  reason: { type: Type.STRING },
                },
                required: ['orderNumber', 'riskLevel', 'reason'],
              },
            },
          },
          required: ['overallStatus', 'summary', 'flaggedOrders'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    await logAiUsage('fraud_audit', 'admin', `Scanned ${ordersSnapshot.length} orders`, 'success', Date.now() - started);
    return parsed;
  } catch (err) {
    await logAiUsage('fraud_audit', 'admin', 'Fraud scan failed', 'error', Date.now() - started);
    throw err;
  }
}
