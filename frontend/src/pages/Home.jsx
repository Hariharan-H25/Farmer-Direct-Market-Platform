import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronRight, ChevronLeft, Percent, Award, Truck, PhoneCall,
  Sprout, BookOpen, Quote, Sparkles, Upload, ShieldCheck,
  HeartHandshake, ArrowRight, RefreshCw, CheckCircle2, AlertCircle, Camera
} from 'lucide-react';
import { fetchProducts, diagnoseCropDisease, fetchCategories } from '../api';
import ProductCard from '../components/ProductCard';
import CameraCapture from '../components/CameraCapture';

const Home = () => {
  // --- 1. Hero Carousel Banner State ---
  const [currentSlide, setCurrentSlide] = useState(0);
  const heroBanners = [
    {
      title: "India's Largest Agri Inputs Marketplace",
      description: 'Empowering farmers with high-quality seeds, crop protection, and nutrition at best prices.',
      img: '/images/farmer_harvesting.png',
      buttonText: 'Shop All Products',
      link: '/products',
      badge: 'SEASONS OF GROWTH'
    },
    {
      title: 'Advanced Crop Nutrition & Fertilizers',
      description: 'Maximize your crop yield and enrich soil quality with certified micro-nutrients & organic fertilizers.',
      img: '/images/grains.png',
      buttonText: 'Explore Crop Nutrition',
      link: '/products?category=Fertilizers',
      badge: 'HIGH YIELD FORMULAS'
    },
    {
      title: 'Premium Seeds & Protection Solutions',
      description: 'Secure your harvest. Explore high-germination hybrid seeds and reliable pest control products.',
      img: '/images/vegetables.png',
      buttonText: 'Browse Seeds',
      link: '/products?category=Seeds',
      badge: 'CERTIFIED GERMINATION'
    }
  ];

  useEffect(() => {
    const slideInterval = setInterval(() => {
      setCurrentSlide((prev) => (prev + 1) % heroBanners.length);
    }, 6000);
    return () => clearInterval(slideInterval);
  }, [heroBanners.length]);

  const nextSlide = () => setCurrentSlide((prev) => (prev + 1) % heroBanners.length);
  const prevSlide = () => setCurrentSlide((prev) => (prev - 1 + heroBanners.length) % heroBanners.length);

  // --- 2. Thirukkural Agriculture State ---
  const [currentKuralIndex, setCurrentKuralIndex] = useState(0);
  const [kuralTab, setKuralTab] = useState('tamil');

  const agricultureKurals = [
    {
      number: 1031,
      tamilLine1: 'சுழன்றும்ஏர்ப் பின்னது உலகம் அதனால்',
      tamilLine2: 'உழந்தும் உழவே தலை.',
      tamilMeaning: 'உலகம் பல தொழில்களைச் செய்து சுழன்றாலும் ஏர்த்தொழிலின் பின்னாலேயே நிற்கின்றது; அதனால் எவ்வளவு துன்புற்றாலும் உழவுத்தொழிலே முதன்மையானது.',
      englishTranslation: "Howe'er they roam, the world must follow still the plougher's team; Though toilsome, culture of the ground as noblest toil esteem.",
      englishMeaning: 'Though people may engage in various other professions, the world ultimately depends on agriculture. Therefore, even though farming is laborious, it is the most excellent and fundamental form of labor.'
    },
    {
      number: 1032,
      tamilLine1: 'உழுவார் உலகத்தார்க்கு ஆணிஅஃ தாற்றாது',
      tamilLine2: 'எழுவாரை எல்லாம் பொறுத்து.',
      tamilMeaning: 'உழவு செய்ய முடியாமல் மற்றத் தொழில்களைச் செய்யச் செல்பவர்களையும் உழுபவர்களே தாங்குவதால், அவர்களே உலகத்தாருக்கு அச்சாணி ஆவர்.',
      englishTranslation: 'The ploughers are the linchpin of the world; they bear them up who other works perform, too weak its toils to share.',
      englishMeaning: 'Agriculturists are the linchpin (the central support) of the world, for they support all those who are unable to till the soil and are engaged in other professions.'
    },
    {
      number: 1033,
      tamilLine1: 'உழுதுண்டு வாழ்வாரே வாழ்வார்மற் றெல்லாம்',
      tamilLine2: 'தொழுதுண்டு பின்செல் பவர்.',
      tamilMeaning: 'உழவுத்தொழில் செய்து அதனால் கிடைக்கும் உணவை உண்டு வாழ்கின்றவர்களே உண்மையாக வாழ்கின்றவர்கள்; மற்றவர்கள் பிறரைத் தொழுது இரந்துண்டு அவர் பின்னே செல்பவர்கள்.',
      englishTranslation: 'Who ploughing eat their food, they truly live: The rest to others bend subservient, eating what they give.',
      englishMeaning: 'They alone live a life of true independence who live by agriculture. All others live a dependent life, bowing before others and eating what is given to them.'
    },
    {
      number: 1038,
      tamilLine1: 'ஏரினும் நன்றால் எருவிடுதல் கட்டபின்',
      tamilLine2: 'நீரினும் நன்றதன் காப்பு.',
      tamilMeaning: 'உழுவதை விட எரு இடுதல் நல்லது; களையும் நீக்கிப் பயிரைக் காப்பது, நீர் பாய்ச்சுவதை விட நல்லது.',
      englishTranslation: 'To cast manure is better than to plough; Weed well; to guard is more than watering now.',
      englishMeaning: 'Adding manure to the soil is better than just ploughing it. After removing the weeds, protecting the crop is more important than even watering it.'
    }
  ];

  const nextKural = () => setCurrentKuralIndex((prev) => (prev + 1) % agricultureKurals.length);
  const prevKural = () => setCurrentKuralIndex((prev) => (prev - 1 + agricultureKurals.length) % agricultureKurals.length);

  // --- 3. Crop Doctor State (Interactive Reference Cases + Real Image API Upload/Camera) ---
  const [selectedDiseaseCase, setSelectedDiseaseCase] = useState(null);
  const [scanState, setScanState] = useState('idle'); // 'idle' | 'scanning' | 'finished' | 'error'
  const [scanError, setScanError] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);
  const previewObjectUrlRef = useRef(null);

  const diseaseCases = [
    {
      id: 'tomato_early_blight',
      crop: 'Tomato',
      symptom: 'Dark spots with concentric target rings on leaves',
      image: 'https://images.unsplash.com/photo-1592924357228-91a4daadcfea?auto=format&fit=crop&q=80&w=600',
      diseaseName: 'Early Blight (Alternaria solani)',
      severity: 'Medium',
      description: 'Early Blight is a common fungal disease causing circular dark brown spots with characteristic target-like concentric rings on older leaves. If left unchecked, it causes defoliation and reduces yield.',
      treatmentChemical: 'Apply Copper Oxychloride or Mancozeb fungicide spray immediately.',
      treatmentOrganic: 'Spray Neem Oil solution and remove infected bottom leaves to prevent splash dispersion.',
      recommendProduct: 'Copper Fungicide',
      isSample: true
    },
    {
      id: 'rice_blast',
      crop: 'Rice',
      symptom: 'Spindle-shaped spots with grey centers on blades',
      image: 'https://images.unsplash.com/photo-1574323347407-f5e1ad6d020b?auto=format&fit=crop&q=80&w=600',
      diseaseName: 'Rice Blast (Magnaporthe oryzae)',
      severity: 'High',
      description: 'One of the most destructive diseases in rice. It appears as spindle-shaped lesions with ash-grey centers and brown borders on leaves. Can cause severe lodging and neck rot.',
      treatmentChemical: 'Apply Tricyclazole 75% WP or Azoxystrobin fungicide.',
      treatmentOrganic: 'Use resistant crop seeds and avoid excessive nitrogenous fertilizers. Spray Pseudomonas fluorescens bio-fungicide.',
      recommendProduct: 'Systemic Fungicide',
      isSample: true
    },
    {
      id: 'corn_rust',
      crop: 'Corn (Maize)',
      symptom: 'Golden brown powdery pustules on leaf surface',
      image: 'https://images.unsplash.com/photo-1518977676601-b53f82aba655?auto=format&fit=crop&q=80&w=600',
      diseaseName: 'Common Rust (Puccinia sorghi)',
      severity: 'Low to Medium',
      description: 'Common Rust produces small, powdery, cinnamon-brown pustules on both upper and lower leaf surfaces. Favored by cool, moist conditions.',
      treatmentChemical: 'Foliar application of Mancozeb or Tebuconazole if infection is widespread.',
      treatmentOrganic: 'Spray liquid sulfur or dust powder. Ensure wide spacing to allow rapid drying of leaves.',
      recommendProduct: 'Sulphur Micronutrient',
      isSample: true
    }
  ];

  useEffect(() => {
    return () => {
      if (previewObjectUrlRef.current) {
        URL.revokeObjectURL(previewObjectUrlRef.current);
      }
    };
  }, []);

  const handleSampleCaseSelect = (diseaseCase) => {
    setScanError('');
    setSelectedDiseaseCase(diseaseCase);
    setScanState('finished');
  };

  const analyzeUploadedLeaf = async (file, previewUrl) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setScanError('Please select a valid JPG, PNG, or WEBP leaf image.');
      setScanState('error');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setScanError('Image size must be 5MB or less.');
      setScanState('error');
      return;
    }

    if (previewObjectUrlRef.current && previewObjectUrlRef.current !== previewUrl) {
      URL.revokeObjectURL(previewObjectUrlRef.current);
    }
    previewObjectUrlRef.current = previewUrl;

    setScanError('');
    setScanState('scanning');
    setSelectedDiseaseCase({
      id: 'uploaded',
      crop: 'Uploaded Sample',
      image: previewUrl,
      isSample: false
    });

    try {
      const formData = new FormData();
      formData.append('cropImage', file);
      const { data } = await diagnoseCropDisease(formData);
      const diag = data?.diagnosis || data;
      setSelectedDiseaseCase({
        id: 'uploaded_result',
        crop: diag?.crop || 'Analyzed Crop',
        image: previewUrl,
        diseaseName: diag?.disease || 'Analysis Complete',
        severity: diag?.severity || 'Moderate',
        description: diag?.symptoms || diag?.prevention || 'Review the recommended treatments below.',
        treatmentChemical: diag?.chemicalRemedy || 'Consult agronomist for dosage.',
        treatmentOrganic: diag?.organicRemedy || 'Apply organic neem-based spray as preventive care.',
        recommendProduct: 'Crop Protection',
        aiProvider: data?.aiProvider,
        confidence: diag?.confidence,
        isSample: false
      });
      setScanState('finished');
    } catch (err) {
      setScanError(err.response?.data?.message || 'Unable to reach AI diagnostic service right now.');
      setScanState('error');
    }
  };

  const handleFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    analyzeUploadedLeaf(file, url);
    e.target.value = '';
  };

  const resetScan = () => {
    setScanState('idle');
    setSelectedDiseaseCase(null);
    setScanError('');
  };

  // --- 4. Trending Products & Dynamic Categories ---
  const [trendingProducts, setTrendingProducts] = useState([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [productsError, setProductsError] = useState('');
  const [displayCategories, setDisplayCategories] = useState([
    { name: 'Seeds', img: 'https://images.unsplash.com/photo-1509316975850-ff9c5deb0cd9?w=300&h=300&fit=crop', desc: 'Hybrid & organic seeds' },
    { name: 'Crop Protection', img: 'https://images.unsplash.com/photo-1582979512210-99b6a53386f9?w=300&h=300&fit=crop', desc: 'Fungicides & insect control' },
    { name: 'Fertilizers', img: 'https://images.unsplash.com/photo-1628088062854-d1870b4553da?w=300&h=300&fit=crop', desc: 'Plant growth promoters' },
    { name: 'Vegetables', img: 'https://images.unsplash.com/photo-1566385101042-1a0aa0c1268c?w=300&h=300&fit=crop', desc: 'Fresh farm vegetables' },
    { name: 'Fruits', img: 'https://images.unsplash.com/photo-1610832958506-aa56368176cf?w=300&h=300&fit=crop', desc: 'Orchard fresh fruits' },
    { name: 'Tools', img: 'https://images.unsplash.com/photo-1589939705384-5185137a7f0f?w=300&h=300&fit=crop', desc: 'Hand tools & shears' },
    { name: 'Irrigation', img: 'https://images.unsplash.com/photo-1518977676601-b53f82aba655?w=300&h=300&fit=crop', desc: 'Drip kits & sprinklers' },
    { name: 'Organic', img: 'https://images.unsplash.com/photo-1574323347407-f5e1ad6d020b?w=300&h=300&fit=crop', desc: 'Bio-pest control & compost' }
  ]);

  useEffect(() => {
    let active = true;
    const loadHomeData = async () => {
      try {
        setLoadingProducts(true);
        setProductsError('');
        const [prodRes, catRes] = await Promise.allSettled([
          fetchProducts({ limit: 4 }),
          fetchCategories()
        ]);

        if (!active) return;

        if (prodRes.status === 'fulfilled') {
          const raw = prodRes.value?.data;
          const items = Array.isArray(raw) ? raw : Array.isArray(raw?.products) ? raw.products : [];
          setTrendingProducts(items.slice(0, 4));
        } else {
          setProductsError('Unable to load live marketplace products right now.');
          setTrendingProducts([]);
        }

        if (catRes.status === 'fulfilled' && Array.isArray(catRes.value?.data) && catRes.value.data.length > 0) {
          const categoryImageMap = {
            vegetables: '/images/vegetables.png',
            fruits: '/images/fruits.png',
            spices: '/images/spices.png',
            grains: '/images/grains.png',
            dairy: '/images/dairy.png',
            seeds: '/images/grains.png',
            fertilizers: '/images/farmer_harvesting.png',
            'crop protection': '/images/spices.png',
            organic: '/images/vegetables.png',
            irrigation: '/images/farmer_harvesting.png',
            'farming equip': '/images/farmer_harvesting.png',
            tools: '/images/farmer_harvesting.png',
            specialty: '/images/fruits.png'
          };
          setDisplayCategories(
            catRes.value.data.slice(0, 8).map((c) => {
              const slug = String(c.name || '').toLowerCase().trim();
              const customImg = c.image && !c.image.includes('photo-1542838132') ? c.image : '';
              return {
                name: c.name,
                img: customImg || categoryImageMap[slug] || '/images/vegetables.png',
                desc: c.description || 'Direct farm catalog'
              };
            })
          );
        }
      } finally {
        if (active) setLoadingProducts(false);
      }
    };
    loadHomeData();
    return () => { active = false; };
  }, []);

  const currentKural = agricultureKurals[currentKuralIndex];

  return (
    <div className="bg-gray-50 dark:bg-slate-950 pb-0 font-poppins text-gray-800 dark:text-gray-100 transition-colors">

      {/* 1. Main Carousel Banner */}
      <section className="w-full relative bg-dark overflow-hidden h-[300px] md:h-[500px]">
        {heroBanners.map((banner, index) => (
          <div
            key={index}
            className={`absolute inset-0 transition-opacity duration-1000 ease-in-out ${
              index === currentSlide ? 'opacity-100 z-10' : 'opacity-0 z-0'
            }`}
          >
            <img
              src={banner.img}
              alt={banner.title}
              className="w-full h-full object-cover opacity-60 scale-105 transition-all duration-[6000ms]"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-dark/95 via-dark/70 to-transparent flex flex-col justify-center px-6 sm:px-12 md:px-24">
              <span className="text-accent tracking-widest font-black text-xs md:text-sm uppercase mb-2 inline-flex items-center gap-1.5">
                <Sparkles size={14} className="fill-accent" /> {banner.badge}
              </span>
              <h1 className="text-2xl sm:text-4xl md:text-6xl font-black text-white max-w-2xl leading-tight mb-4 drop-shadow">
                {banner.title}
              </h1>
              <p className="text-gray-200 text-xs sm:text-sm md:text-lg max-w-xl mb-6 sm:mb-8 font-medium">
                {banner.description}
              </p>
              <div className="flex flex-wrap gap-4">
                <Link
                  to={banner.link}
                  className="bg-primary hover:bg-[#0c4a29] text-white font-bold py-2.5 px-6 sm:py-3.5 sm:px-8 rounded-lg shadow-lg transition-all flex items-center gap-2 text-xs sm:text-sm cursor-pointer border-b-4 border-[#07321b]"
                >
                  {banner.buttonText} <ChevronRight size={16} />
                </Link>
                <div className="hidden sm:flex items-center gap-2 text-white/90 text-xs font-semibold bg-white/10 backdrop-blur-md px-4 rounded-lg border border-white/10">
                  <ShieldCheck size={16} className="text-emerald-400" /> 100% Quality Guarantee
                </div>
              </div>
            </div>
          </div>
        ))}

        <button
          onClick={prevSlide}
          aria-label="Previous Slide"
          className="absolute left-4 top-1/2 -translate-y-1/2 bg-white/10 hover:bg-white/20 text-white p-2.5 rounded-full backdrop-blur-sm z-20 transition-all border border-white/10"
        >
          <ChevronLeft size={20} />
        </button>
        <button
          onClick={nextSlide}
          aria-label="Next Slide"
          className="absolute right-4 top-1/2 -translate-y-1/2 bg-white/10 hover:bg-white/20 text-white p-2.5 rounded-full backdrop-blur-sm z-20 transition-all border border-white/10"
        >
          <ChevronRight size={20} />
        </button>

        <div className="absolute bottom-4 left-0 right-0 flex justify-center space-x-2.5 z-20">
          {heroBanners.map((_, i) => (
            <button
              key={i}
              aria-label={`Slide ${i + 1}`}
              onClick={() => setCurrentSlide(i)}
              className={`h-3 rounded-full transition-all duration-300 ${
                i === currentSlide ? 'bg-primary w-8' : 'bg-gray-400/50 hover:bg-gray-400 w-3'
              }`}
            />
          ))}
        </div>
      </section>

      {/* 2. Top Categories Grid */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-12 bg-white dark:bg-slate-900 mt-6 rounded-2xl shadow-sm border border-gray-100 dark:border-white/10">
        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-end gap-3 mb-8">
          <div>
            <span className="text-primary dark:text-emerald-400 font-bold text-xs uppercase tracking-wider flex items-center gap-1">
              <Sprout size={14} /> Agricultural Inputs &amp; Produce
            </span>
            <h2 className="text-2xl sm:text-3xl font-black text-gray-900 dark:text-white tracking-tight">Shop By Category</h2>
          </div>
          <Link to="/products" className="text-sm text-primary dark:text-emerald-400 font-bold hover:underline flex items-center gap-1 group self-start sm:self-auto">
            View All Categories <ChevronRight size={16} className="group-hover:translate-x-1 transition-transform" />
          </Link>
        </div>
        <div className="grid grid-cols-4 md:grid-cols-8 gap-3 sm:gap-4 md:gap-6">
          {displayCategories.map((cat, i) => (
            <Link key={i} to={`/products?category=${encodeURIComponent(cat.name)}`} className="flex flex-col items-center group">
              <div className="w-14 h-14 sm:w-18 sm:h-18 md:w-20 md:h-20 rounded-full overflow-hidden mb-2 sm:mb-3 border-2 border-transparent group-hover:border-primary transition-all duration-300 bg-gray-100 dark:bg-slate-800 flex items-center justify-center p-0.5">
                <img
                  src={cat.img}
                  alt={cat.name}
                  className="w-full h-full object-cover rounded-full group-hover:scale-105 transition-transform duration-300"
                  onError={(e) => {
                    e.target.onerror = null;
                    e.target.src = '/images/vegetables.png';
                  }}
                />
              </div>
              <h4 className="text-[11px] sm:text-xs md:text-sm text-center font-bold text-gray-800 dark:text-gray-200 group-hover:text-primary dark:group-hover:text-emerald-400 transition-colors truncate max-w-full">
                {cat.name}
              </h4>
              <p className="hidden sm:block text-[10px] text-gray-500 dark:text-gray-400 text-center font-medium mt-0.5 line-clamp-1">
                {cat.desc}
              </p>
            </Link>
          ))}
        </div>
      </section>

      {/* 3. Advisory Ribbon */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 mt-6">
        <div className="bg-gradient-to-r from-[#0F5A32] to-[#1f7e4a] text-white p-6 rounded-2xl shadow-md border border-[#2e8c56]/20 flex flex-col md:flex-row items-center justify-between gap-6 relative overflow-hidden">
          <div className="flex items-center gap-4 text-center md:text-left flex-col sm:flex-row">
            <div className="bg-accent text-white p-4 rounded-xl shadow-lg shrink-0">
              <PhoneCall size={28} />
            </div>
            <div>
              <h3 className="text-lg sm:text-xl font-black text-white">Order Assisted Shopping &amp; Crop Advisory</h3>
              <p className="text-emerald-100 text-xs sm:text-sm font-medium mt-1">
                Need help picking seeds, fertilizers, or checking order status? Reach our agronomy support desk anytime.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <Link to="/support" className="bg-accent text-white hover:bg-amber-600 transition-colors font-black text-sm px-6 py-3 rounded-lg shadow-lg border-b-4 border-amber-700 flex items-center gap-2">
              Open Help Desk
            </Link>
            <a href="tel:180030002434" className="text-xs text-emerald-100 hover:text-white font-bold underline">
              1800-3000-2434
            </a>
          </div>
        </div>
      </section>

      {/* 4. Thirukkural Agriculture Carousel Section */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 mt-4">
        <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-gray-100 dark:border-white/10 overflow-hidden grid grid-cols-1 lg:grid-cols-12">
          <div className="lg:col-span-4 bg-[#0F5A32] text-white p-8 sm:p-10 flex flex-col justify-between relative">
            <div className="relative space-y-4">
              <span className="bg-accent text-white text-[10px] font-black uppercase px-2.5 py-1 rounded-full tracking-widest inline-flex items-center gap-1">
                <BookOpen size={12} /> வள்ளுவம் &amp; வேளாண்மை
              </span>
              <h3 className="text-2xl sm:text-3xl font-black leading-tight text-white">
                திருக்குறள் <br />
                <span className="text-accent">அதிகாரம்: உழவு</span>
              </h3>
              <p className="text-emerald-100 text-xs sm:text-sm leading-relaxed font-medium">
                விவசாயத்தின் மேன்மையையும், உழவர்களின் முக்கியத்துவத்தையும் இரண்டாயிரம் ஆண்டுகளுக்கு முன்பே எடுத்துரைத்த வள்ளுவரின் வரிகள்.
              </p>
            </div>
            <div className="relative pt-8 lg:pt-0 shrink-0">
              <Quote size={40} className="text-accent/40 mb-2" />
              <p className="text-xs text-emerald-200/90 font-bold tracking-wider uppercase">
                Thirukkural - Chapter 104 <br />
                Farming &amp; Agriculture
              </p>
            </div>
          </div>

          <div className="lg:col-span-8 p-6 sm:p-10 flex flex-col justify-between bg-gradient-to-br from-white to-gray-50/50 dark:from-slate-900 dark:to-slate-950">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-gray-100 dark:border-white/10 pb-6 mb-6">
              <span className="text-sm font-bold text-gray-500 dark:text-gray-400 flex items-center gap-2">
                <span className="bg-primary/10 text-primary dark:text-emerald-400 text-xs font-black h-6 w-12 rounded-full flex items-center justify-center">
                  #{currentKural.number}
                </span>
                குறள் / Couplet
              </span>

              <div className="bg-gray-100 dark:bg-slate-800 p-0.5 rounded-lg inline-flex self-start sm:self-auto border border-gray-200 dark:border-white/10">
                <button
                  onClick={() => setKuralTab('tamil')}
                  className={`px-4 py-1.5 text-xs font-bold rounded-md transition-all ${
                    kuralTab === 'tamil' ? 'bg-white dark:bg-slate-700 text-primary dark:text-emerald-400 shadow-sm' : 'text-gray-500 dark:text-gray-400'
                  }`}
                >
                  தமிழ் உரை
                </button>
                <button
                  onClick={() => setKuralTab('english')}
                  className={`px-4 py-1.5 text-xs font-bold rounded-md transition-all ${
                    kuralTab === 'english' ? 'bg-white dark:bg-slate-700 text-primary dark:text-emerald-400 shadow-sm' : 'text-gray-500 dark:text-gray-400'
                  }`}
                >
                  English Explanation
                </button>
              </div>
            </div>

            <div className="min-h-[140px] flex flex-col justify-center py-2">
              <div className="space-y-2 pl-4 border-l-4 border-accent">
                <p className="text-lg sm:text-2xl font-black text-gray-900 dark:text-white leading-relaxed italic">
                  "{currentKural.tamilLine1}"
                </p>
                <p className="text-lg sm:text-2xl font-black text-gray-900 dark:text-white leading-relaxed italic">
                  "{currentKural.tamilLine2}"
                </p>
              </div>

              {kuralTab === 'tamil' ? (
                <div className="mt-6 text-sm text-gray-700 dark:text-gray-200 bg-emerald-50/60 dark:bg-emerald-950/40 p-4 rounded-xl border border-emerald-100 dark:border-emerald-900/50">
                  <h5 className="font-black text-primary dark:text-emerald-400 uppercase text-[10px] tracking-wider mb-1.5">விளக்கம்</h5>
                  <p className="leading-relaxed font-medium">{currentKural.tamilMeaning}</p>
                </div>
              ) : (
                <div className="mt-6 space-y-4">
                  <div className="text-sm text-gray-700 dark:text-gray-200 italic bg-gray-50 dark:bg-slate-800 p-4 rounded-xl border border-gray-100 dark:border-white/10">
                    <h5 className="font-black text-gray-400 uppercase text-[10px] tracking-wider mb-1.5">English Translation</h5>
                    <p className="leading-relaxed font-semibold">"{currentKural.englishTranslation}"</p>
                  </div>
                  <div className="text-sm text-gray-700 dark:text-gray-200 bg-emerald-50/60 dark:bg-emerald-950/40 p-4 rounded-xl border border-emerald-100 dark:border-emerald-900/50">
                    <h5 className="font-black text-primary dark:text-emerald-400 uppercase text-[10px] tracking-wider mb-1.5">Meaning</h5>
                    <p className="leading-relaxed font-medium">{currentKural.englishMeaning}</p>
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between mt-8 border-t border-gray-100 dark:border-white/10 pt-6">
              <div className="flex gap-1.5">
                {agricultureKurals.map((_, idx) => (
                  <button
                    key={idx}
                    aria-label={`Couplet ${idx + 1}`}
                    onClick={() => setCurrentKuralIndex(idx)}
                    className={`h-2.5 rounded-full transition-all duration-300 ${
                      idx === currentKuralIndex ? 'bg-accent w-6' : 'bg-gray-200 dark:bg-slate-700 w-2.5'
                    }`}
                  />
                ))}
              </div>
              <div className="flex gap-2">
                <button
                  onClick={prevKural}
                  aria-label="Previous Couplet"
                  className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-white/10 text-gray-600 dark:text-gray-300 p-2 rounded-lg transition-colors shadow-sm cursor-pointer"
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  onClick={nextKural}
                  aria-label="Next Couplet"
                  className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-white/10 text-gray-600 dark:text-gray-300 p-2 rounded-lg transition-colors shadow-sm cursor-pointer"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 5. Crop Doctor Tool Section */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-gray-100 dark:border-white/10 p-6 sm:p-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between mb-8 gap-4 border-b border-gray-100 dark:border-white/10 pb-6">
            <div>
              <span className="text-accent font-bold text-xs uppercase tracking-wider flex items-center gap-1.5">
                <Sparkles size={14} className="fill-accent" /> Crop Doctor - AI Diagnostic Tool
              </span>
              <h2 className="text-2xl sm:text-3xl font-black text-gray-900 dark:text-white tracking-tight mt-1">Is Your Crop Sick?</h2>
              <p className="text-gray-500 dark:text-gray-400 text-sm mt-1">
                Capture or upload a real leaf photo for API-backed diagnosis, or review sample reference guides.
              </p>
            </div>

            <Link
              to="/market"
              className="flex items-center gap-2 text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-[#0F5A32] dark:text-emerald-300 border border-emerald-100 dark:border-emerald-800 py-2 px-4 rounded-lg shrink-0"
            >
              <ShieldCheck size={16} /> Open Full Market &amp; AI Hub
            </Link>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-5 space-y-6">
              <div className="border-2 border-dashed border-gray-200 dark:border-slate-700 rounded-xl p-6 text-center hover:border-primary/50 transition-colors bg-gray-50/70 dark:bg-slate-800/50">
                <Upload size={28} className="text-emerald-600 dark:text-emerald-400 mx-auto mb-2" />
                <span className="font-bold text-sm text-gray-800 dark:text-white block">Scan Your Own Crop Photo</span>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 max-w-xs mx-auto">
                  Upload or capture a clear photo of an affected leaf (JPG, PNG, WEBP up to 5MB).
                </p>
                <input
                  type="file"
                  id="cropDocUpload"
                  accept="image/*"
                  className="hidden"
                  onChange={handleFileUpload}
                />
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => document.getElementById('cropDocUpload').click()}
                    className="bg-primary text-white hover:bg-[#0c4a29] py-2 px-4 rounded-lg font-bold text-xs shadow-sm transition-colors cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <Upload size={14} /> Upload Photo
                  </button>
                  <button
                    type="button"
                    onClick={() => setCameraOpen(true)}
                    className="bg-white dark:bg-slate-900 border border-gray-300 dark:border-slate-600 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-slate-700 py-2 px-4 rounded-lg font-bold text-xs shadow-sm transition-colors cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <Camera size={14} /> Use Camera
                  </button>
                </div>
              </div>

              <h4 className="font-bold text-xs text-gray-600 dark:text-gray-400 tracking-wide uppercase">
                Reference Disease Library
              </h4>

              <div className="space-y-3">
                {diseaseCases.map((dCase) => (
                  <button
                    key={dCase.id}
                    type="button"
                    onClick={() => handleSampleCaseSelect(dCase)}
                    className={`w-full text-left p-4 rounded-xl border transition-all flex items-center gap-4 cursor-pointer ${
                      selectedDiseaseCase?.id === dCase.id
                        ? 'border-primary bg-emerald-50/40 dark:bg-emerald-950/30 ring-2 ring-primary/10'
                        : 'border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 hover:border-primary/50'
                    }`}
                  >
                    <div className="w-14 h-14 rounded-lg overflow-hidden shrink-0 border border-gray-200 dark:border-slate-700">
                      <img src={dCase.image} alt={dCase.crop} className="w-full h-full object-cover" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-black text-xs text-primary dark:text-emerald-400 uppercase">{dCase.crop}</span>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          dCase.severity === 'High'
                            ? 'bg-red-50 dark:bg-red-950 text-red-600 dark:text-red-300'
                            : dCase.severity === 'Medium'
                            ? 'bg-amber-50 dark:bg-amber-950 text-amber-600 dark:text-amber-300'
                            : 'bg-green-50 dark:bg-green-950 text-green-600 dark:text-green-300'
                        }`}>
                          {dCase.severity} Severity
                        </span>
                      </div>
                      <h5 className="font-bold text-sm text-gray-900 dark:text-white truncate mt-1">{dCase.symptom}</h5>
                    </div>
                    <ChevronRight size={16} className="text-gray-400 shrink-0" />
                  </button>
                ))}
              </div>
            </div>

            <div className="lg:col-span-7">
              <div className="bg-slate-900 text-white rounded-2xl overflow-hidden min-h-[420px] flex flex-col relative border border-slate-800 shadow-inner">
                {scanState === 'scanning' && selectedDiseaseCase && (
                  <div className="flex-1 flex flex-col items-center justify-center p-8 space-y-6">
                    <div className="relative w-56 h-56 rounded-xl overflow-hidden border border-slate-700 bg-slate-950 flex items-center justify-center">
                      <img src={selectedDiseaseCase.image} alt="Analyzing crop" className="w-full h-full object-cover opacity-75" />
                    </div>
                    <p className="text-xs text-emerald-400 font-bold animate-pulse">
                      Uploading image &amp; running Crop Doctor diagnostic API...
                    </p>
                  </div>
                )}

                {scanState === 'error' && (
                  <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-4">
                    <AlertCircle size={40} className="text-red-400" />
                    <h4 className="text-lg font-black text-white">Diagnostic Request Failed</h4>
                    <p className="text-sm text-red-200 max-w-md">{scanError}</p>
                    <button onClick={resetScan} className="bg-slate-800 hover:bg-slate-700 text-white px-4 py-2 rounded-lg text-xs font-bold">
                      Try Another Image
                    </button>
                  </div>
                )}

                {scanState === 'finished' && selectedDiseaseCase && (
                  <div className="flex-1 flex flex-col justify-between p-6 sm:p-8 space-y-6">
                    <div className="flex justify-between items-start gap-4">
                      <div>
                        <span className="text-[10px] font-black bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 px-2 py-0.5 rounded-full uppercase tracking-wider">
                          {selectedDiseaseCase.isSample ? 'Reference Case Guide' : 'Diagnostic Result'}
                          {selectedDiseaseCase.confidence ? ` • ${selectedDiseaseCase.confidence}` : ''}
                        </span>
                        <h4 className="text-xl sm:text-2xl font-black text-white mt-1.5 flex items-center gap-2">
                          <CheckCircle2 className="text-emerald-400 shrink-0" size={24} /> {selectedDiseaseCase.diseaseName}
                        </h4>
                      </div>
                      <button
                        onClick={resetScan}
                        className="text-xs font-bold text-gray-300 hover:text-white flex items-center gap-1 bg-slate-800 py-1.5 px-3 rounded-lg border border-slate-700 cursor-pointer"
                      >
                        <RefreshCw size={12} /> Reset
                      </button>
                    </div>

                    <div className="space-y-4">
                      <div>
                        <h5 className="text-xs font-black text-gray-400 uppercase tracking-widest mb-1">Symptoms &amp; Notes</h5>
                        <p className="text-gray-200 text-sm leading-relaxed font-medium">{selectedDiseaseCase.description}</p>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="bg-slate-950 p-4 rounded-xl border border-slate-800">
                          <h6 className="text-xs font-black text-red-400 uppercase tracking-widest mb-1.5 flex items-center gap-1">
                            <AlertCircle size={12} /> Chemical Solution
                          </h6>
                          <p className="text-gray-300 text-xs leading-relaxed font-semibold">{selectedDiseaseCase.treatmentChemical}</p>
                        </div>
                        <div className="bg-slate-950 p-4 rounded-xl border border-slate-800">
                          <h6 className="text-xs font-black text-emerald-400 uppercase tracking-widest mb-1.5 flex items-center gap-1">
                            <CheckCircle2 size={12} /> Organic Remedy
                          </h6>
                          <p className="text-gray-300 text-xs leading-relaxed font-semibold">{selectedDiseaseCase.treatmentOrganic}</p>
                        </div>
                      </div>
                    </div>

                    <div className="border-t border-slate-800 pt-5 flex flex-col sm:flex-row items-center justify-between gap-4">
                      <div>
                        <span className="text-[10px] text-gray-400 block font-bold uppercase">Search Marketplace For</span>
                        <span className="text-sm font-bold text-white block">{selectedDiseaseCase.recommendProduct}</span>
                      </div>
                      <Link
                        to={`/products?search=${encodeURIComponent(selectedDiseaseCase.recommendProduct.split(' ')[0])}`}
                        className="bg-primary hover:bg-[#0c4a29] text-white font-bold py-2.5 px-5 rounded-lg text-xs shadow-lg transition-colors flex items-center gap-1.5 w-full sm:w-auto justify-center"
                      >
                        Find Treatment Inputs <ArrowRight size={14} />
                      </Link>
                    </div>
                  </div>
                )}

                {scanState === 'idle' && (
                  <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-4">
                    <div className="w-16 h-16 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-emerald-400 mb-2">
                      <Sprout size={32} />
                    </div>
                    <div>
                      <h4 className="text-lg font-black text-white">AI Diagnostic Screen</h4>
                      <p className="text-gray-400 text-xs sm:text-sm max-w-sm mt-1">
                        Upload or capture a leaf photo to run live Crop Doctor diagnostics, or click any reference case on the left.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 6. Promotional Banners */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-white/10 rounded-2xl overflow-hidden relative h-56 group shadow-sm">
            <img src="/images/farmer_harvesting.png" className="w-full h-full object-cover opacity-80 group-hover:scale-105 transition-transform duration-500" alt="Quality Fertilizers" />
            <div className="absolute inset-0 bg-gradient-to-r from-dark/90 via-dark/50 to-transparent p-8 flex flex-col justify-center">
              <span className="text-accent font-black uppercase text-xs tracking-wider mb-1">Seasonal Inputs</span>
              <h3 className="text-xl sm:text-2xl font-black text-white mb-2 leading-tight">Certified Organic &amp; Mineral<br />Fertilizer Catalog</h3>
              <Link to="/products?category=Fertilizers" className="text-white text-xs font-bold underline flex items-center gap-1 group-hover:text-accent transition-colors">
                Browse Fertilizers <ChevronRight size={14} />
              </Link>
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-white/10 rounded-2xl overflow-hidden relative h-56 group shadow-sm">
            <img src="/images/grains.png" className="w-full h-full object-cover opacity-80 group-hover:scale-105 transition-transform duration-500" alt="High Yield Seeds" />
            <div className="absolute inset-0 bg-gradient-to-r from-dark/90 via-dark/50 to-transparent p-8 flex flex-col justify-center">
              <span className="text-accent font-black uppercase text-xs tracking-wider mb-1">High Germination</span>
              <h3 className="text-xl sm:text-2xl font-black text-white mb-2 leading-tight">Verified Farm Fresh<br />Seeds &amp; Produce</h3>
              <Link to="/products?category=Seeds" className="text-white text-xs font-bold underline flex items-center gap-1 group-hover:text-accent transition-colors">
                Browse Seeds <ChevronRight size={14} />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* 7. Live Marketplace Products */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <div className="flex justify-between items-end mb-8 border-b border-gray-200 dark:border-white/10 pb-5">
          <div>
            <span className="text-primary dark:text-emerald-400 font-bold text-xs uppercase tracking-wider flex items-center gap-1">
              <Percent size={14} /> Direct Harvest Catalog
            </span>
            <h2 className="text-2xl sm:text-3xl font-black text-gray-900 dark:text-white tracking-tight mt-1">Featured Farm Products</h2>
          </div>
          <Link to="/products" className="text-xs sm:text-sm text-primary dark:text-emerald-400 font-bold hover:underline flex items-center gap-1 group">
            Browse All Products <ChevronRight size={16} className="group-hover:translate-x-1 transition-transform" />
          </Link>
        </div>

        {loadingProducts ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-6 animate-pulse">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={idx} className="bg-white dark:bg-slate-900 rounded-xl h-64 sm:h-96 border border-gray-100 dark:border-white/10" />
            ))}
          </div>
        ) : productsError ? (
          <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-2xl p-6 text-center text-sm text-amber-800 dark:text-amber-200">
            {productsError}
          </div>
        ) : trendingProducts.length > 0 ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-6">
            {trendingProducts.map((product) => (
              <ProductCard key={product._id || product.id} product={product} />
            ))}
          </div>
        ) : (
          <div className="bg-white dark:bg-slate-900 border border-gray-100 dark:border-white/10 rounded-2xl p-8 text-center">
            <p className="text-sm text-gray-500 dark:text-gray-400">No products published yet. Farmers can list items from their portal.</p>
          </div>
        )}
      </section>

      {/* 8. Direct Farm Quality Standards */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <h3 className="text-sm font-black text-center text-gray-500 dark:text-gray-400 uppercase tracking-widest mb-8">Direct Farm Quality Standards</h3>
        <div className="grid grid-cols-2 md:grid-cols-6 gap-4 items-center">
          {[
            { label: '100% Direct Harvest', icon: Sprout },
            { label: 'Zero Middlemen', icon: HeartHandshake },
            { label: 'Verified Farmers', icon: ShieldCheck },
            { label: 'Quality Assured', icon: Award },
            { label: 'Tracked Delivery', icon: Truck },
            { label: 'Transparent Pricing', icon: CheckCircle2 },
          ].map((item, i) => {
            const Icon = item.icon;
            return (
              <div key={i} className="bg-white dark:bg-slate-900 border border-gray-100 dark:border-white/10 p-4 rounded-xl flex flex-col items-center justify-center gap-2 h-24 shadow-sm hover:border-primary/40 transition-all text-center">
                <Icon size={24} className="text-primary dark:text-emerald-400" />
                <span className="text-xs font-bold text-gray-700 dark:text-gray-200">{item.label}</span>
              </div>
            );
          })}
        </div>
      </section>

      <CameraCapture
        isOpen={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={(file, url) => analyzeUploadedLeaf(file, url)}
        title="Capture Crop Leaf Photo"
        subtitle="Frame the affected leaf clearly in good lighting"
        defaultFacingMode="environment"
      />
    </div>
  );
};

export default Home;
