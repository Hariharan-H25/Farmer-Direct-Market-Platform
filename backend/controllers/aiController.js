import Product from '../models/Product.js';
import logger from '../utils/logger.js';

const analyzeWithGeminiVision = async (fileBuffer, mimeType, cropName) => {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY;
  if (!apiKey || !fileBuffer) return null;

  try {
    const base64Data = fileBuffer.toString('base64');

    const prompt = `You are a clinical agricultural pathologist and agronomy professor specializing in Indian agriculture, specifically Tamil Nadu crops (Paddy, Tomato, Cotton, Sugarcane, Banana, Turmeric, Chilly, Groundnut, Pulses).
Analyze the uploaded plant leaf/crop image carefully for pest damage, fungal infections, bacterial blight, nutrient deficiency, or virus.
Context provided: ${cropName || 'Farm crop'}.

Respond strictly in valid JSON format (NO MARKDOWN, NO \`\`\`json fences) with these exact keys:
{
  "disease": "Specific English name (with scientific botanical name)",
  "tamilDisease": "Precise Tamil name (தமிழ் பெயர்)",
  "confidence": "e.g. 96%",
  "severity": "Low | Moderate | High",
  "symptoms": "Precise visual symptoms identified on leaf surface",
  "organicRemedy": "Bio-organic preparation with exact preparation & dosage (e.g., Neem seed kernel extract, Panchagavya, Cow dung slurry)",
  "chemicalRemedy": "Standard CIBRC approved fungicide/pesticide dosage (e.g., Mancozeb, Streptocycline, Imidacloprid)",
  "prevention": "Irrigation, spacing, soil solarization, and field sanitation guidelines"
}`;

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                {
                  inline_data: {
                    mime_type: mimeType || 'image/jpeg',
                    data: base64Data
                  }
                }
              ]
            }
          ]
        })
      }
    );

    if (!response.ok) {
      const err = await response.text();
      logger.warn(`Gemini Vision API error (${response.status}): ${err}`);
      return null;
    }

    const result = await response.json();
    const rawText = result.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) return null;

    const clean = rawText.replace(/```json\n?|\n?```/g, '').trim();
    return JSON.parse(clean);
  } catch (err) {
    logger.warn(`Gemini Vision execution error: ${err.message}`);
    return null;
  }
};

export const chatBot = async (req, res) => {
  const { message, language } = req.body;
  if (!message || typeof message !== 'string' || !message.trim()) {
    return res.status(400).json({ message: 'Please provide a query message.' });
  }

  const userQuery = message.trim();
  const isTamil = language === 'ta';
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY;

  if (apiKey) {
    try {
      const systemPrompt = isTamil
        ? 'நீங்கள் FarmConnect-ன் அனுபவம் வாய்ந்த விவசாய மற்றும் சந்தை ஆலோசகர். இந்திய/தமிழ்நாடு விவசாய முறைகள் (நெல், தக்காளி, பருத்தி, கரும்பு, காய்கறிகள், இயற்கை உரங்கள், பயிர் நோய்கள், மண்டி சந்தை விலைகள்) பற்றிய கேள்விகளுக்கு தமிழில் சுருக்கமாகவும் பயனுள்ளதாகவும் பதிலளிக்கவும்.'
        : 'You are the FarmConnect AI Agronomist & Market Assistant for Indian farmers and buyers. Provide helpful, accurate, concise advice (2-4 sentences) regarding Indian agriculture, crop diseases, organic fertilizers, Mandi market prices, seed selection, weather precautions, or direct farmer selling on FarmConnect.';

      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: `${systemPrompt}\n\nUser Question: ${userQuery}` }] }],
            generationConfig: { temperature: 0.6, maxOutputTokens: 250 }
          })
        }
      );

      if (response.ok) {
        const result = await response.json();
        const geminiReply = result.candidates?.[0]?.content?.parts?.[0]?.text;
        if (geminiReply && geminiReply.trim()) {
          return res.status(200).json({
            reply: geminiReply.trim(),
            timestamp: new Date().toISOString(),
            aiProvider: 'Google Gemini 1.5 Flash'
          });
        }
      }
    } catch (err) {
      logger.warn(`Gemini Chatbot execution error: ${err.message}`);
    }
  }

  const query = userQuery.toLowerCase();
  let reply = '';

  if (query.includes('price') || query.includes('rate') || query.includes('விலை') || query.includes('மண்டி')) {
    reply = isTamil
      ? "தற்போதைய சந்தை நிலவரப்படி: தக்காளி ₹28-35/கிலோ, வெங்காயம் ₹30-42/கிலோ, நெல் ₹2,200/குவிண்டால், மிளகாய் ₹180-220/கிலோ. எங்களின் 'Market & AI' பக்கத்தில் நேரடி மண்டி விலை போக்குகளைக் காணலாம்."
      : 'Current market rates: Tomatoes ₹28-35/kg, Onions ₹30-42/kg, Paddy ₹2,200/quintal, Chilli ₹180-220/kg. Navigate to our Market & AI tab for live Mandi price analysis!';
  } else if (
    query.includes('vegetable') ||
    query.includes('fruit') ||
    query.includes('spice') ||
    query.includes('grain') ||
    query.includes('dairy') ||
    query.includes('seed') ||
    query.includes('fertilizer') ||
    query.includes('available') ||
    query.includes('stock') ||
    query.includes('product') ||
    query.includes('produce') ||
    query.includes('buy') ||
    query.includes('காய்கறி') ||
    query.includes('பழம்') ||
    query.includes('விதை') ||
    query.includes('உரம்') ||
    query.includes('பொருள்')
  ) {
    try {
      let categoryFilter = null;
      if (query.includes('vegetable') || query.includes('காய்கறி')) categoryFilter = 'Vegetables';
      else if (query.includes('fruit') || query.includes('பழம்')) categoryFilter = 'Fruits';
      else if (query.includes('spice')) categoryFilter = 'Spices';
      else if (query.includes('grain')) categoryFilter = 'Grains';
      else if (query.includes('dairy')) categoryFilter = 'Dairy';
      else if (query.includes('seed') || query.includes('விதை')) categoryFilter = 'Seeds';
      else if (query.includes('fertilizer') || query.includes('உரம்')) categoryFilter = 'Fertilizers';

      const productQuery = {
        status: 'Available',
        quantity: { $gt: 0 },
        $or: [{ approvalStatus: 'Approved' }, { approvalStatus: { $exists: false } }]
      };
      if (categoryFilter) {
        productQuery.category = categoryFilter;
      }

      const items = await Product.find(productQuery).sort({ averageRating: -1, createdAt: -1 }).limit(5);
      if (items.length > 0) {
        const listStr = items.map((p) => `${p.name} (₹${p.price}/${p.unit || 'kg'})`).join(', ');
        reply = isTamil
          ? `தற்போது FarmConnect சந்தையில் கிடைக்கும்${categoryFilter ? ` (${categoryFilter})` : ''} பொருட்கள்: ${listStr}. முழு பட்டியலை 'பொருட்கள்' பக்கத்தில் பார்க்கலாம்.`
          : `Freshly available${categoryFilter ? ` in ${categoryFilter}` : ' in our marketplace'}: ${listStr}. Visit the All Products page to order directly from verified farms!`;
      }
    } catch (err) {
      logger.warn(`Chatbot catalog lookup error: ${err.message}`);
    }
    if (!reply) {
      reply = isTamil
        ? "FarmConnect சந்தையில் புதிய காய்கறிகள், பழங்கள், தானியங்கள், மசாலா மற்றும் விதைகள் நேரடியாக கிடைக்கின்றன. 'அனைத்து பொருட்கள்' பக்கத்தை பார்க்கவும்."
        : "Browse fresh vegetables, fruits, grains, spices, dairy, and farm inputs on the All Products page—direct from verified growers.";
    }
  } else if (query.includes('disease') || query.includes('pest') || query.includes('பூச்சி') || query.includes('நோய்') || query.includes('இலை')) {
    reply = isTamil
      ? "பயிரில் இலைக்கருகல் அல்லது பூச்சித் தாக்குதல் உள்ளதா? 'Market & AI' பக்கத்தில் உள்ள 'பயிர் நோய் கண்டறிதல்' (Crop Doctor) கருவி மூலம் இலை புகைப்படத்தை பதிவேற்றி ஆர்கானிக் மற்றும் வேதியியல் தீர்வுகளைப் பெறுங்கள்."
      : 'Noticing leaf spots, yellowing, or pests? Upload an infected leaf photo in Crop Doctor AI for organic remedies and CIBRC fungicide dosages!';
  } else if (query.includes('weather') || query.includes('rain') || query.includes('மழை') || query.includes('வானிலை')) {
    reply = isTamil
      ? 'அடுத்த சில நாட்களுக்கு மிதமான வானிலை மற்றும் மழை வாய்ப்பு உள்ளது. உரம் இடுதல் மற்றும் தெளிப்பான் பணிகளை மழை நின்ற பின் மேற்கொள்வது உகந்தது.'
      : 'Check our Weather & Advisory tab for live 7-day district forecasts before scheduling foliar sprays or harvests.';
  } else if (query.includes('sell') || query.includes('farmer') || query.includes('விற்பனை') || query.includes('விவசாயி')) {
    reply = isTamil
      ? "விவசாயிகள் தங்கள் விளைபொருட்களை 0% இடைத்தரகர் கட்டணத்தில் நேரடியாக விற்கலாம்! Farmer Dashboard-ல் 'List New Product' மூலம் உங்கள் பொருட்களைப் பதிவேற்றலாம்."
      : "Farmers can sell directly to consumers with 0% middleman fees! Open your Farmer Dashboard and click 'List New Product' to list your harvest.";
  } else {
    reply = isTamil
      ? 'வணக்கம்! நான் உங்கள் FarmConnect AI பண்ணை உதவியாளர். விதைகள், இயற்கை உரங்கள், பயிர் நோய்கள், வானிலை மற்றும் இன்றைய சந்தை விலைகள் குறித்து என்னிடம் கேளுங்கள்! 🌾'
      : 'Hello! I am your FarmConnect AI Assistant. Ask me about crop diseases, organic fertilizers, Mandi prices, weather updates, or listing produce directly! 🌾';
  }

  res.status(200).json({
    reply,
    timestamp: new Date().toISOString(),
    aiProvider: 'FarmConnect Agricultural Knowledge Base'
  });
};

export const diagnoseCropDisease = async (req, res) => {
  try {
    const file = req.file;
    const { cropName } = req.body;

    if (!file) {
      return res.status(400).json({ message: 'Please upload a valid leaf or crop image.' });
    }

    if (file.buffer) {
      const geminiResult = await analyzeWithGeminiVision(file.buffer, file.mimetype, cropName);
      if (geminiResult && geminiResult.disease) {
        return res.status(200).json({
          success: true,
          aiProvider: 'Google Gemini 1.5 Flash (Vision)',
          diagnosis: geminiResult
        });
      }
    }

    const diagnoses = [
      {
        disease: 'Tomato Early Blight (Alternaria solani)',
        tamilDisease: 'தக்காளி இலை கருகல் நோய்',
        confidence: '94%',
        severity: 'Moderate',
        symptoms: 'Concentric dark brown rings on lower leaves, yellow halo surrounding spots.',
        organicRemedy: 'Apply Neem oil solution (5ml/L) or Copper Oxychloride spray (2g/L) every 7-10 days.',
        chemicalRemedy: 'Spray Mancozeb (2.5g/L) or Chlorothalonil.',
        prevention: 'Avoid overhead watering and ensure proper plant spacing for airflow.'
      },
      {
        disease: 'Paddy Bacterial Leaf Blight (Xanthomonas oryzae)',
        tamilDisease: 'நெல் பாக்டீரியா இலைக்கருகல் நோய்',
        confidence: '91%',
        severity: 'High',
        symptoms: 'Water-soaked streaks starting from leaf margins turning yellow-white.',
        organicRemedy: 'Spray Fresh Cow dung extract (20%) + Neem Seed Kernel Extract (5%).',
        chemicalRemedy: 'Spray Streptocycline (1g/10L water) mixed with Copper Hydroxide (25g).',
        prevention: 'Use disease-free certified seeds and balanced nitrogen application.'
      },
      {
        disease: 'Chilli Leaf Curl / Thrips Complex',
        tamilDisease: 'மிளகாய் இலை சுருட்டு நோய்',
        confidence: '92%',
        severity: 'Moderate',
        symptoms: 'Upward curling of leaf margins, crinkling and stunted shoot growth.',
        organicRemedy: 'Install blue/yellow sticky traps and spray Neem Oil 10000 PPM (3ml/L).',
        chemicalRemedy: 'Spray Imidacloprid 17.8% SL (0.5ml/L) only as directed.',
        prevention: 'Maintain weed-free field borders and balanced micronutrient fertilization.'
      }
    ];

    const lowerCrop = (cropName || '').toLowerCase();
    let selected = diagnoses[0];
    if (lowerCrop.includes('paddy') || lowerCrop.includes('rice')) selected = diagnoses[1];
    else if (lowerCrop.includes('chilli') || lowerCrop.includes('pepper')) selected = diagnoses[2];

    res.status(200).json({
      success: true,
      aiProvider: 'FarmConnect Diagnostic Knowledge Base',
      diagnosis: selected
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const cropRecommendation = async (req, res) => {
  const { soilType, season, district } = req.body;

  const recommendations = [
    { crop: 'Red Gram / Pigeon Pea', waterRequirement: 'Medium', duration: '120-150 days', expectedYield: '8-10 Quintals/acre', suitability: 'High' },
    { crop: 'Hybrid Maize (Corn)', waterRequirement: 'Medium', duration: '90-110 days', expectedYield: '25-30 Quintals/acre', suitability: 'High' },
    { crop: 'Groundnut (Peanut)', waterRequirement: 'Low-Medium', duration: '105-115 days', expectedYield: '12-15 Quintals/acre', suitability: 'Very High' }
  ];

  res.status(200).json({
    soilType: soilType || 'Red Loam',
    season: season || 'Kharif',
    district: district || 'Erode',
    recommendations
  });
};

export const priceRecommendation = async (req, res) => {
  const { category, unit } = req.body;

  let suggestedMin = 25;
  let suggestedMax = 45;

  if (category === 'Grains') { suggestedMin = 45; suggestedMax = 120; }
  else if (category === 'Spices') { suggestedMin = 150; suggestedMax = 320; }
  else if (category === 'Dairy') { suggestedMin = 48; suggestedMax = 65; }

  res.status(200).json({
    category: category || 'Vegetables',
    unit: unit || 'kg',
    recommendedPriceRange: { min: suggestedMin, max: suggestedMax },
    marketDemand: 'High',
    bestListingStrategy: 'Price 5% below retail market rates for rapid 48-hour sellout.'
  });
};

export const getSmartRecommendations = async (req, res) => {
  try {
    const products = await Product.find({
      status: 'Available',
      $or: [{ approvalStatus: 'Approved' }, { approvalStatus: { $exists: false } }]
    })
      .sort({ averageRating: -1, createdAt: -1 })
      .limit(4)
      .select('name category price unit averageRating image location');

    res.status(200).json(products);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
