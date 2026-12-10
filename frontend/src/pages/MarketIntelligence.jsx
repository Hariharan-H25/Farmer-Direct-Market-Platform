import { useState, useEffect, useRef } from 'react';
import { useLanguage } from '../context/LanguageContext';
import WeatherWidget from '../components/WeatherWidget';
import CameraCapture from '../components/CameraCapture';
import { fetchMarketTrends, diagnoseCropDisease } from '../api';

const DEFAULT_MARKET_DATA = {
  topDemandCrop: 'Ponni Paddy & Green Chilli',
  priceTrendOverview: 'Regional demand remains active across key Tamil Nadu wholesale markets.',
  recommendedCropForNextSeason: 'Groundnut / Red Gram (lower water requirement)',
  mandiPrices: [
    { crop: 'Tomato (தக்காளி)', mandi: 'Erode Main Mandi', pricePerKg: 32, change: '+₹3/kg', trend: 'up', demand: 'High', bestSellTime: 'Next 48 Hours' },
    { crop: 'Onion (வெங்காயம்)', mandi: 'Ottanchatram Market', pricePerKg: 38, change: '-₹1/kg', trend: 'down', demand: 'Moderate', bestSellTime: 'Hold 3-5 Days' },
    { crop: 'Paddy - Ponni (நெல்)', mandi: 'Thanjavur Grains APMC', pricePerQuintal: 2350, change: '+₹50/q', trend: 'up', demand: 'Very High', bestSellTime: 'Immediate' },
    { crop: 'Green Chilli (பச்சை மிளகாய்)', mandi: 'Coimbatore Vegetable Market', pricePerKg: 45, change: '+₹5/kg', trend: 'up', demand: 'High', bestSellTime: 'Next 24 Hours' },
    { crop: 'Turmeric (மஞ்சள்)', mandi: 'Erode Turmeric Market', pricePerQuintal: 14500, change: 'Stable', trend: 'stable', demand: 'High', bestSellTime: 'This Week' }
  ]
};

const trendColor = (trend) => {
  if (trend === 'up') return 'text-emerald-400';
  if (trend === 'down') return 'text-red-400';
  return 'text-gray-400';
};

const trendIcon = (trend) => {
  if (trend === 'up') return '↑';
  if (trend === 'down') return '↓';
  return '→';
};

const QUICK_CROPS = ['Tomato', 'Paddy', 'Chilli', 'Cotton', 'Turmeric', 'Banana'];

const CropDiseaseDetector = ({ lang }) => {
  const [image, setImage] = useState(null);
  const [preview, setPreview] = useState(null);
  const [cropName, setCropName] = useState('');
  const [result, setResult] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [loading, setLoading] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const previewRef = useRef(null);

  useEffect(() => {
    return () => {
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    };
  }, []);

  const acceptSelectedFile = (file, urlOverride) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorMsg('Please select a JPG, PNG, or WEBP image file.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setErrorMsg('Image exceeds 5MB limit.');
      return;
    }
    const nextUrl = urlOverride || URL.createObjectURL(file);
    if (previewRef.current && previewRef.current !== nextUrl) {
      URL.revokeObjectURL(previewRef.current);
    }
    previewRef.current = nextUrl;
    setImage(file);
    setPreview(nextUrl);
    setResult(null);
    setErrorMsg('');
  };

  const handleFile = (e) => {
    const file = e.target.files?.[0];
    acceptSelectedFile(file);
    e.target.value = '';
  };

  const handleAnalyze = async () => {
    if (!image) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const formData = new FormData();
      formData.append('cropImage', image);
      if (cropName.trim()) formData.append('cropName', cropName.trim());
      const { data } = await diagnoseCropDisease(formData);
      setResult({ ...(data?.diagnosis || data), aiProvider: data?.aiProvider });
    } catch (err) {
      setErrorMsg(err.response?.data?.message || 'Unable to run crop diagnostic API right now.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-white/10 dark:bg-gray-900/80 backdrop-blur-md border border-white/20 dark:border-gray-800 rounded-3xl p-5 sm:p-7 text-white shadow-xl">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg sm:text-xl font-bold text-emerald-400 flex items-center gap-2">
          {lang === 'ta' ? 'AI பயிர் நோய் கண்டறிதல்' : 'AI Crop Doctor & Disease Detector'}
        </h3>
        <span className="text-[11px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-2.5 py-1 rounded-full font-semibold">
          API Vision
        </span>
      </div>

      <p className="text-gray-300 text-xs sm:text-sm mb-4">
        {lang === 'ta'
          ? 'உங்கள் பயிர் இலை படத்தை பதிவேற்றி நோய் மற்றும் சிகிச்சை முறைகளை தெரிந்துகொள்ளுங்கள்.'
          : 'Capture with camera or upload a leaf image to run server diagnosis and treatment advice.'}
      </p>

      <div className="border-2 border-dashed border-emerald-500/40 bg-white/5 rounded-2xl p-6 flex flex-col items-center justify-center gap-3 mb-4 text-center">
        {preview ? (
          <div className="flex flex-col items-center gap-2">
            <img src={preview} alt="Leaf preview" className="max-h-52 rounded-xl object-contain border border-white/20 shadow-md" />
          </div>
        ) : (
          <div className="text-sm font-semibold text-white">
            {lang === 'ta' ? 'புகைப்படம் எடுக்கவும் / பதிவேற்றவும்' : 'Capture or upload a crop leaf image (JPG, PNG, WEBP)'}
          </div>
        )}
        <div className="flex flex-wrap justify-center gap-2 mt-1">
          <label className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl text-xs font-bold cursor-pointer">
            <input type="file" accept="image/*" onChange={handleFile} className="hidden" />
            {preview ? 'Replace Image File' : 'Upload Leaf File'}
          </label>
          <button
            type="button"
            onClick={() => setCameraOpen(true)}
            className="bg-slate-800 hover:bg-slate-700 border border-white/20 text-white px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
          >
            Open Live Camera
          </button>
        </div>
      </div>

      <div className="mb-3">
        <div className="text-xs text-gray-400 mb-1.5 font-medium">
          {lang === 'ta' ? 'பயிரைத் தேர்ந்தெடுக்கவும்:' : 'Select or type crop name:'}
        </div>
        <div className="flex flex-wrap gap-1.5 mb-2">
          {QUICK_CROPS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCropName(c)}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                cropName === c ? 'bg-emerald-600 text-white font-bold' : 'bg-white/10 text-gray-300 hover:bg-white/20'
              }`}
            >
              {c}
            </button>
          ))}
        </div>
        <input
          value={cropName}
          onChange={(e) => setCropName(e.target.value)}
          placeholder={lang === 'ta' ? 'பயிர் பெயர்' : 'Crop name (e.g. Tomato, Paddy, Chilli)'}
          className="w-full bg-white/10 border border-white/20 rounded-xl px-4 py-2.5 text-sm text-white placeholder-gray-400 outline-none focus:border-emerald-500 transition-colors"
        />
      </div>

      {errorMsg && (
        <div className="mb-3 p-3 rounded-xl bg-red-500/20 border border-red-500/40 text-xs text-red-200 font-semibold">
          {errorMsg}
        </div>
      )}

      <button
        onClick={handleAnalyze}
        disabled={!image || loading}
        className="w-full py-3 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-40 rounded-xl font-bold text-sm sm:text-base transition-all cursor-pointer disabled:cursor-not-allowed flex items-center justify-center gap-2"
      >
        {loading ? (
          <span>{lang === 'ta' ? 'பகுப்பாய்வு செய்யப்படுகிறது...' : 'Analyzing via API...'}</span>
        ) : (
          <span>{lang === 'ta' ? 'நோயை கண்டறி' : 'Diagnose Crop Disease'}</span>
        )}
      </button>

      {result && (
        <div className="mt-5 bg-emerald-950/70 border border-emerald-600/50 rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-800/50 pb-3">
            <div>
              <h4 className="font-bold text-emerald-300 text-base sm:text-lg">{result.disease}</h4>
              {result.tamilDisease && <p className="text-xs sm:text-sm text-emerald-200">{result.tamilDisease}</p>}
            </div>
            {result.confidence && (
              <span className="text-xs bg-emerald-600 text-white px-2.5 py-1 rounded-full font-bold">
                {result.confidence} match
              </span>
            )}
          </div>
          {result.aiProvider && (
            <div className="text-[11px] text-emerald-400 font-semibold">Provider: {result.aiProvider}</div>
          )}
          {result.symptoms && (
            <div className="text-xs sm:text-sm text-gray-200">
              <span className="text-amber-300 font-bold">Symptoms: </span>{result.symptoms}
            </div>
          )}
          {result.organicRemedy && (
            <div className="text-xs sm:text-sm text-gray-200 bg-emerald-900/40 border border-emerald-700/40 p-3 rounded-xl">
              <span className="text-emerald-300 font-bold block mb-1">Organic Remedy:</span>
              {result.organicRemedy}
            </div>
          )}
          {result.chemicalRemedy && result.chemicalRemedy !== 'None required.' && (
            <div className="text-xs sm:text-sm text-gray-200 bg-blue-900/30 border border-blue-700/40 p-3 rounded-xl">
              <span className="text-blue-300 font-bold block mb-1">Recommended Spray:</span>
              {result.chemicalRemedy}
            </div>
          )}
          {result.prevention && (
            <div className="text-xs sm:text-sm text-gray-200">
              <span className="text-teal-300 font-bold">Prevention: </span>{result.prevention}
            </div>
          )}
        </div>
      )}

      <CameraCapture
        isOpen={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={(file, url) => acceptSelectedFile(file, url)}
        title="Capture Crop Leaf Sample"
        subtitle="Center the affected leaf in frame"
        defaultFacingMode="environment"
      />
    </div>
  );
};

const MarketIntelligence = () => {
  const { lang } = useLanguage();
  const [market, setMarket] = useState(DEFAULT_MARKET_DATA);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState('prices');

  useEffect(() => {
    let isMounted = true;
    fetchMarketTrends()
      .then((r) => {
        if (isMounted && r?.data) setMarket(r.data);
      })
      .catch(() => {
        if (isMounted) setMarket(DEFAULT_MARKET_DATA);
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });
    return () => { isMounted = false; };
  }, []);

  const activeMarket = market || DEFAULT_MARKET_DATA;

  const tabs = [
    { id: 'prices', label: lang === 'ta' ? 'மண்டி விலைகள்' : 'Mandi Prices', icon: '📊' },
    { id: 'weather', label: lang === 'ta' ? 'வானிலை அறிக்கை' : 'Weather & Advisory', icon: '🌤️' },
    { id: 'disease', label: lang === 'ta' ? 'AI பயிர் டாக்டர்' : 'AI Crop Doctor', icon: '🔬' },
  ];

  return (
    <div className="min-h-screen bg-gray-950 text-white py-6 sm:py-10">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="mb-6 sm:mb-8">
          <div className="inline-flex items-center gap-2 px-3 py-1 bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 rounded-full text-xs font-bold mb-2">
            {lang === 'ta' ? 'நேரலை சந்தை மற்றும் வேளாண் நுண்ணறிவு' : 'Market & Agronomy Intelligence'}
          </div>
          <h1 className="text-2xl sm:text-4xl font-black bg-gradient-to-r from-emerald-400 via-teal-300 to-emerald-200 bg-clip-text text-transparent">
            {lang === 'ta' ? 'FarmConnect சந்தை & AI மையம்' : 'FarmConnect Market & AI Hub'}
          </h1>
        </div>

        <div className="flex gap-2 sm:gap-3 mb-6 sm:mb-8 overflow-x-auto pb-1">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-4 sm:px-5 py-2.5 rounded-xl font-bold text-xs sm:text-sm whitespace-nowrap transition-all cursor-pointer ${
                activeTab === tab.id
                  ? 'bg-emerald-600 text-white shadow-lg border border-emerald-500/50'
                  : 'bg-white/10 text-gray-300 hover:bg-white/20 border border-white/10'
              }`}
            >
              <span>{tab.icon}</span>
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        {activeTab === 'prices' && (
          <div className="space-y-5 sm:space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
              <div className="bg-gradient-to-br from-emerald-950/70 to-emerald-900/40 border border-emerald-700/50 rounded-2xl p-4 sm:p-5">
                <div className="text-xs text-emerald-300 uppercase tracking-wider font-bold mb-1">
                  {lang === 'ta' ? 'அதிக தேவை உள்ள பயிர்' : 'Top Demand Crop'}
                </div>
                <div className="text-base sm:text-lg font-bold text-white">{activeMarket.topDemandCrop}</div>
              </div>
              <div className="bg-gradient-to-br from-blue-950/70 to-blue-900/40 border border-blue-700/50 rounded-2xl p-4 sm:p-5">
                <div className="text-xs text-blue-300 uppercase tracking-wider font-bold mb-1">
                  {lang === 'ta' ? 'சந்தை கண்ணோட்டம்' : 'Market Overview'}
                </div>
                <div className="text-xs sm:text-sm text-gray-200 leading-relaxed">{activeMarket.priceTrendOverview}</div>
              </div>
            </div>

            <div className="bg-white/5 border border-white/10 rounded-2xl sm:rounded-3xl overflow-hidden shadow-xl">
              <div className="px-4 sm:px-6 py-4 border-b border-white/10 flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-emerald-300 text-sm sm:text-base">
                    {lang === 'ta' ? 'தமிழ்நாடு மண்டி விலைகள்' : 'Regional Mandi Commodity Rates'}
                  </h3>
                </div>
                {loading && <span className="text-xs text-emerald-400 animate-pulse font-semibold">Refreshing...</span>}
              </div>

              <div className="divide-y divide-white/10">
                {activeMarket.mandiPrices.map((item, i) => (
                  <div key={i} className="px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-white/5">
                    <div className="flex-1">
                      <div className="font-bold text-white text-sm sm:text-base">{item.crop}</div>
                      <div className="text-xs text-gray-400 mt-0.5">{item.mandi}</div>
                    </div>
                    <div className="flex items-center justify-between sm:justify-end sm:gap-6">
                      <div className="text-left sm:text-right">
                        <div className="font-black text-lg sm:text-2xl text-emerald-400">
                          ₹{item.pricePerKg || item.pricePerQuintal}
                          <span className="text-xs text-gray-400 font-normal ml-0.5">/{item.pricePerKg ? 'kg' : 'quintal'}</span>
                        </div>
                        <div className={`text-xs font-bold ${trendColor(item.trend)} flex items-center sm:justify-end gap-1`}>
                          <span>{trendIcon(item.trend)}</span>
                          <span>{item.change}</span>
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <span className="text-[11px] px-2.5 py-0.5 rounded-full font-bold bg-emerald-600/40 text-emerald-200">
                          {item.demand} Demand
                        </span>
                        <span className="text-[10px] sm:text-xs text-amber-300 font-medium">{item.bestSellTime}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'weather' && <WeatherWidget />}
        {activeTab === 'disease' && <CropDiseaseDetector lang={lang} />}
      </div>
    </div>
  );
};

export default MarketIntelligence;
