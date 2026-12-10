import { useState, useEffect } from 'react';
import { useLocation, useNavigate, useParams, Link } from 'react-router-dom';
import {
  Star, ShoppingCart, Minus, Plus, MapPin, Leaf, Truck, Shield,
  ChevronLeft, Heart, Share2, CheckCircle, Package, Clock, Loader2, AlertCircle
} from 'lucide-react';
import { useCart } from '../context/CartContext';
import { useAuth } from '../context/AuthContext';
import {
  fetchProductById,
  fetchWishlist,
  addToWishlist,
  removeFromWishlist,
  addReview,
  resolveMediaUrl
} from '../api';
import AddressMapPicker from '../components/AddressMapPicker';

const ProductDetails = () => {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { addToCart } = useCart();
  const { isAuthenticated, userResult } = useAuth();

  const [product, setProduct] = useState(location.state?.product || null);
  const [loading, setLoading] = useState(!location.state?.product);
  const [loadError, setLoadError] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [addedToCart, setAddedToCart] = useState(false);
  const [isFavorited, setIsFavorited] = useState(false);
  const [wishlistBusy, setWishlistBusy] = useState(false);
  const [shareToast, setShareToast] = useState('');
  const [activeTab, setActiveTab] = useState('description');

  // Review state
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);
  const [reviewFeedback, setReviewFeedback] = useState({ type: '', text: '' });

  const initialProductRef = location.state?.product;

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    let active = true;

    const loadProduct = async () => {
      if (!id) return;
      try {
        if (!initialProductRef) setLoading(true);
        setLoadError('');
        const { data } = await fetchProductById(id);
        if (active && data) {
          setProduct(data);
        }
      } catch (err) {
        if (active && !initialProductRef) {
          setLoadError(err.response?.data?.message || 'Unable to load product details.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    loadProduct();
    return () => { active = false; };
  }, [id, initialProductRef]);

  useEffect(() => {
    if (!isAuthenticated || !product?._id) {
      const t = setTimeout(() => setIsFavorited(false), 0);
      return () => clearTimeout(t);
    }
    let active = true;
    fetchWishlist()
      .then(({ data }) => {
        if (!active || !Array.isArray(data)) return;
        const found = data.some((item) => (item._id || item) === product._id);
        setIsFavorited(found);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [isAuthenticated, product?._id]);

  if (loading) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center gap-3 text-gray-500 dark:text-gray-400">
        <Loader2 className="animate-spin text-primary dark:text-emerald-400" size={36} />
        <p className="text-sm font-semibold">Loading farm product details...</p>
      </div>
    );
  }

  if (loadError || !product) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center px-4 text-center space-y-4">
        <AlertCircle size={48} className="text-red-500" />
        <h2 className="text-2xl font-black text-gray-900 dark:text-white">Product Not Available</h2>
        <p className="text-sm text-gray-500 dark:text-gray-400 max-w-md">{loadError || 'This product could not be found.'}</p>
        <Link to="/products" className="btn-primary">Back to Marketplace</Link>
      </div>
    );
  }

  const maxStock = typeof product.quantity === 'number' ? product.quantity : 50;
  const isOutOfStock = maxStock <= 0 || product.status === 'Out of Stock';

  const galleryImages = Array.from(
    new Set(
      [...(Array.isArray(product.images) ? product.images : []), product.image]
        .filter(Boolean)
        .map((url) => resolveMediaUrl(url))
    )
  );
  const currentImage = galleryImages[activeImageIdx] || galleryImages[0] || '/images/vegetables.png';

  const handleToggleWishlist = async () => {
    if (!isAuthenticated) {
      navigate('/login');
      return;
    }
    if (!product._id || wishlistBusy) return;
    setWishlistBusy(true);
    try {
      if (isFavorited) {
        await removeFromWishlist(product._id);
        setIsFavorited(false);
      } else {
        await addToWishlist(product._id);
        setIsFavorited(true);
      }
    } catch (err) {
      setShareToast(err.response?.data?.message || 'Could not update wishlist');
      setTimeout(() => setShareToast(''), 2500);
    } finally {
      setWishlistBusy(false);
    }
  };

  const handleShare = async () => {
    const shareUrl = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title: product.name, url: shareUrl });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(shareUrl);
        setShareToast('Product link copied to clipboard!');
        setTimeout(() => setShareToast(''), 2500);
      }
    } catch {
      // ignore user cancel
    }
  };

  const handleAddToCart = () => {
    if (isOutOfStock) return;
    addToCart({ ...product, availableStock: maxStock }, quantity);
    setAddedToCart(true);
    setTimeout(() => setAddedToCart(false), 2500);
  };

  const handleBuyNow = () => {
    if (isOutOfStock) return;
    addToCart({ ...product, availableStock: maxStock }, quantity);
    navigate('/cart');
  };

  const handleReviewSubmit = async (e) => {
    e.preventDefault();
    if (!isAuthenticated) {
      navigate('/login');
      return;
    }
    setSubmittingReview(true);
    setReviewFeedback({ type: '', text: '' });
    try {
      const { data } = await addReview(product._id, {
        rating: reviewRating,
        comment: reviewComment.trim()
      });
      setProduct(data);
      setReviewComment('');
      setReviewFeedback({ type: 'success', text: 'Your rating and review has been saved!' });
    } catch (err) {
      setReviewFeedback({
        type: 'error',
        text: err.response?.data?.message || 'Unable to submit review.'
      });
    } finally {
      setSubmittingReview(false);
    }
  };

  // Resolve farm coordinates if populated on product.farmer
  const farmerCoords = (() => {
    const coords = product.farmer?.location?.coordinates;
    if (coords && typeof coords.lat === 'number' && typeof coords.lng === 'number' && (coords.lat !== 0 || coords.lng !== 0)) {
      return { lat: coords.lat, lng: coords.lng };
    }
    if (Array.isArray(coords) && coords.length === 2 && (coords[0] !== 0 || coords[1] !== 0)) {
      return { lat: coords[1], lng: coords[0] };
    }
    return null;
  })();

  const reviews = Array.isArray(product.reviews) ? product.reviews : [];
  const totalPrice = (product.price * quantity).toFixed(0);
  const displayRating = product.averageRating || product.rating || 0;

  const highlights = [
    { icon: <Leaf size={20} />, title: 'Farm Direct', desc: 'Authentic harvest source' },
    { icon: <Truck size={20} />, title: 'Direct Dispatch', desc: 'Tracked farm delivery' },
    { icon: <Shield size={20} />, title: 'Quality Verified', desc: 'Platform standards checked' },
    { icon: <Package size={20} />, title: 'Secure Packing', desc: 'Safe agricultural transport' },
  ];

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-slate-950 text-gray-900 dark:text-gray-100 transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 flex items-center justify-between">
        <button
          onClick={() => navigate(-1)}
          className="group flex items-center gap-2 text-gray-600 dark:text-gray-300 hover:text-primary dark:hover:text-emerald-400 font-medium transition-colors cursor-pointer"
        >
          <ChevronLeft size={20} className="group-hover:-translate-x-1 transition-transform" />
          Back to Marketplace
        </button>
        {shareToast && (
          <span className="text-xs font-bold bg-emerald-600 text-white px-3 py-1.5 rounded-full shadow">
            {shareToast}
          </span>
        )}
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-10 lg:gap-14">

          {/* Image Gallery */}
          <div className="space-y-4">
            <div className="relative bg-white dark:bg-slate-900 rounded-3xl overflow-hidden shadow-lg border border-gray-100 dark:border-white/10 aspect-square group">
              <img
                src={currentImage}
                alt={product.name}
                onError={(e) => {
                  e.target.onerror = null;
                  e.target.src = '/images/vegetables.png';
                }}
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
              />

              <div className="absolute top-5 left-5 bg-white/95 dark:bg-slate-900/90 backdrop-blur-md px-4 py-1.5 rounded-xl text-xs font-black text-primary dark:text-emerald-400 shadow">
                {product.category}
              </div>

              <div className="absolute top-5 right-5 flex flex-col gap-3">
                <button
                  type="button"
                  onClick={handleToggleWishlist}
                  disabled={wishlistBusy}
                  aria-label="Toggle Wishlist"
                  className={`p-3 rounded-xl shadow-lg backdrop-blur-md transition-all cursor-pointer ${
                    isFavorited
                      ? 'bg-red-500 text-white scale-105'
                      : 'bg-white/95 dark:bg-slate-900/90 text-gray-600 dark:text-gray-300 hover:text-red-500'
                  }`}
                >
                  <Heart size={20} fill={isFavorited ? 'currentColor' : 'none'} />
                </button>
                <button
                  type="button"
                  onClick={handleShare}
                  aria-label="Share Product"
                  className="bg-white/95 dark:bg-slate-900/90 backdrop-blur-md p-3 rounded-xl shadow-lg text-gray-600 dark:text-gray-300 hover:text-primary transition-colors cursor-pointer"
                >
                  <Share2 size={20} />
                </button>
              </div>

              <div className={`absolute bottom-5 left-5 px-4 py-1.5 rounded-xl text-xs font-bold flex items-center gap-2 shadow-lg ${
                isOutOfStock ? 'bg-red-600 text-white' : 'bg-emerald-600 text-white'
              }`}>
                <CheckCircle size={15} />
                {isOutOfStock ? 'Out of Stock' : `${maxStock} ${product.unit} available`}
              </div>
            </div>

            {galleryImages.length > 1 && (
              <div className="flex gap-3 overflow-x-auto pb-1">
                {galleryImages.map((imgUrl, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setActiveImageIdx(idx)}
                    className={`w-20 h-20 rounded-xl overflow-hidden border-2 shrink-0 cursor-pointer ${
                      activeImageIdx === idx ? 'border-primary' : 'border-transparent opacity-70'
                    }`}
                  >
                    <img src={imgUrl} alt="" className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Product Details */}
          <div className="space-y-6">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <div className="flex items-center gap-1 bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 px-3 py-1 rounded-lg font-bold">
                  <Star size={14} fill="currentColor" />
                  <span>{displayRating > 0 ? displayRating : 'New'}</span>
                  <span className="text-xs opacity-75">({reviews.length})</span>
                </div>
                <span className="text-gray-400">•</span>
                <div className="flex items-center gap-1 text-gray-600 dark:text-gray-300">
                  <MapPin size={14} className="text-primary dark:text-emerald-400" />
                  <span className="font-medium">
                    {product.location || product.farmer?.location?.district || 'India'}
                  </span>
                </div>
                {product.brand && (
                  <>
                    <span className="text-gray-400">•</span>
                    <span className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase">{product.brand}</span>
                  </>
                )}
              </div>

              <h1 className="text-3xl lg:text-5xl font-black text-gray-900 dark:text-white tracking-tight leading-tight">
                {product.name}
              </h1>

              <p className="text-gray-600 dark:text-gray-300 text-base leading-relaxed">
                {product.description || `Fresh quality ${product.name} sourced directly from verified farmers.`}
              </p>

              <div className="flex items-center gap-4 p-4 bg-white dark:bg-slate-900 border border-gray-200 dark:border-white/10 rounded-2xl">
                <div className="w-12 h-12 rounded-xl bg-primary/10 dark:bg-emerald-950 flex items-center justify-center text-primary dark:text-emerald-400 font-black text-lg shrink-0">
                  {(product.farmer?.name || 'F').charAt(0).toUpperCase()}
                </div>
                <div>
                  <div className="text-xs font-bold text-gray-400 uppercase tracking-wider">Verified Producer</div>
                  <div className="font-bold text-gray-900 dark:text-white text-base">
                    {product.farmer?.name || 'FarmConnect Verified Seller'}
                  </div>
                  {product.farmer?.farmName && (
                    <div className="text-xs text-gray-500 dark:text-gray-400 font-medium mt-0.5">
                      Farm: {product.farmer.farmName}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Price Box */}
            <div className="bg-gradient-to-r from-emerald-50 to-teal-50 dark:from-emerald-950/50 dark:to-teal-950/40 rounded-2xl p-6 border border-emerald-100 dark:border-emerald-900/60">
              <div className="flex items-end justify-between">
                <div>
                  <span className="text-xs text-gray-500 dark:text-gray-400 font-bold uppercase tracking-wider">
                    Price per {product.unit}
                  </span>
                  <div className="flex items-baseline gap-2 mt-1">
                    <span className="text-4xl sm:text-5xl font-black text-gray-900 dark:text-white">₹{product.price}</span>
                    {product.originalPrice && product.originalPrice > product.price && (
                      <span className="text-base text-gray-400 line-through font-medium">₹{product.originalPrice}</span>
                    )}
                    {product.discount > 0 && (
                      <span className="bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300 text-xs font-black px-2 py-1 rounded-lg ml-1">
                        -{product.discount}%
                      </span>
                    )}
                  </div>
                </div>
                <div className="text-right">
                  <span className="text-xs text-gray-500 dark:text-gray-400 font-bold">Total</span>
                  <div className="text-2xl sm:text-3xl font-black text-primary dark:text-emerald-400">₹{totalPrice}</div>
                </div>
              </div>
            </div>

            {/* Quantity & Action Buttons */}
            <div className="space-y-3">
              <label className="text-xs font-black text-gray-700 dark:text-gray-300 uppercase tracking-wider block">
                Quantity ({product.unit})
              </label>
              <div className="flex flex-wrap items-center gap-4">
                <div className="flex items-center bg-white dark:bg-slate-900 border-2 border-gray-200 dark:border-white/10 rounded-2xl overflow-hidden shadow-sm">
                  <button
                    type="button"
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    className="p-3.5 hover:bg-gray-50 dark:hover:bg-slate-800 text-gray-600 dark:text-gray-300 disabled:opacity-30 cursor-pointer"
                    disabled={quantity <= 1 || isOutOfStock}
                  >
                    <Minus size={18} strokeWidth={3} />
                  </button>
                  <span className="w-14 text-center text-xl font-black text-gray-900 dark:text-white">{quantity}</span>
                  <button
                    type="button"
                    onClick={() => setQuantity((q) => Math.min(maxStock, q + 1))}
                    className="p-3.5 hover:bg-gray-50 dark:hover:bg-slate-800 text-gray-600 dark:text-gray-300 disabled:opacity-30 cursor-pointer"
                    disabled={quantity >= maxStock || isOutOfStock}
                  >
                    <Plus size={18} strokeWidth={3} />
                  </button>
                </div>
                <div className="flex items-center gap-2 text-xs sm:text-sm text-gray-500 dark:text-gray-400">
                  <Clock size={14} />
                  <span className="font-medium">
                    {isOutOfStock ? 'Currently out of stock' : `${maxStock} ${product.unit} in stock`}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-4 pt-2">
              <button
                type="button"
                onClick={handleAddToCart}
                disabled={isOutOfStock}
                className={`flex-1 py-4 rounded-2xl text-base font-black flex items-center justify-center gap-3 transition-all shadow-lg cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  addedToCart
                    ? 'bg-emerald-500 text-white'
                    : 'bg-primary hover:bg-[#0c4a29] text-white'
                }`}
              >
                {addedToCart ? (
                  <>
                    <CheckCircle size={22} /> Added to Cart!
                  </>
                ) : (
                  <>
                    <ShoppingCart size={22} /> {isOutOfStock ? 'Out of Stock' : `Add to Cart — ₹${totalPrice}`}
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleBuyNow}
                disabled={isOutOfStock}
                className="sm:w-auto px-8 py-4 rounded-2xl text-base font-black border-2 border-primary text-primary dark:text-emerald-400 dark:border-emerald-500 hover:bg-primary hover:text-white transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Buy Now
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Highlights */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {highlights.map((item, idx) => (
            <div key={idx} className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-gray-100 dark:border-white/10 flex items-start gap-4">
              <div className="bg-primary/10 dark:bg-emerald-950 text-primary dark:text-emerald-400 p-3 rounded-xl shrink-0">
                {item.icon}
              </div>
              <div>
                <div className="font-black text-gray-900 dark:text-white text-sm">{item.title}</div>
                <div className="text-gray-500 dark:text-gray-400 text-xs font-medium mt-0.5">{item.desc}</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Tabs */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-20">
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-gray-100 dark:border-white/10 shadow-sm overflow-hidden">
          <div className="flex border-b border-gray-100 dark:border-white/10 overflow-x-auto">
            {['description', 'location', 'reviews', 'delivery'].map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={`flex-1 py-4 px-4 text-center font-bold text-xs sm:text-sm uppercase tracking-wider transition-all relative whitespace-nowrap cursor-pointer ${
                  activeTab === tab
                    ? 'text-primary dark:text-emerald-400'
                    : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-white'
                }`}
              >
                {tab === 'reviews' ? `Reviews (${reviews.length})` : tab}
                {activeTab === tab && (
                  <div className="absolute bottom-0 left-1/4 right-1/4 h-0.5 bg-primary dark:bg-emerald-400 rounded-full" />
                )}
              </button>
            ))}
          </div>

          <div className="p-6 sm:p-10">
            {activeTab === 'description' && (
              <div className="space-y-6">
                <h3 className="text-2xl font-black text-gray-900 dark:text-white">About this product</h3>
                <p className="text-gray-600 dark:text-gray-300 leading-relaxed text-base">
                  {product.description || `Cultivated and supplied directly by ${product.farmer?.name || 'local verified farmers'}.`}
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2">
                  <div className="bg-gray-50 dark:bg-slate-800 rounded-2xl p-4">
                    <div className="text-xs text-gray-400 font-bold uppercase">Category</div>
                    <div className="text-base font-black text-gray-900 dark:text-white mt-1">{product.category}</div>
                  </div>
                  <div className="bg-gray-50 dark:bg-slate-800 rounded-2xl p-4">
                    <div className="text-xs text-gray-400 font-bold uppercase">Unit</div>
                    <div className="text-base font-black text-gray-900 dark:text-white mt-1">Per {product.unit}</div>
                  </div>
                  <div className="bg-gray-50 dark:bg-slate-800 rounded-2xl p-4">
                    <div className="text-xs text-gray-400 font-bold uppercase">Origin</div>
                    <div className="text-base font-black text-gray-900 dark:text-white mt-1">{product.location || 'India'}</div>
                  </div>
                  <div className="bg-gray-50 dark:bg-slate-800 rounded-2xl p-4">
                    <div className="text-xs text-gray-400 font-bold uppercase">Rating</div>
                    <div className="text-base font-black text-gray-900 dark:text-white mt-1 flex items-center gap-1">
                      <Star size={16} fill="#f59e0b" className="text-amber-500" /> {displayRating > 0 ? `${displayRating}/5` : 'No ratings'}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'location' && (
              <div className="space-y-5">
                <h3 className="text-2xl font-black text-gray-900 dark:text-white">Farm Location</h3>
                <div className="flex items-center gap-2 text-gray-600 dark:text-gray-300">
                  <MapPin size={18} className="text-primary dark:text-emerald-400" />
                  <span className="font-bold text-base">
                    {product.location || product.farmer?.farmName || 'Producer Location'}
                  </span>
                </div>
                {farmerCoords ? (
                  <AddressMapPicker
                    initialLocation={farmerCoords}
                    readOnly={true}
                    savedAddressLabel={product.farmer?.farmName || product.location}
                    title="Producer Farm Location"
                  />
                ) : (
                  <div className="p-8 rounded-2xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-white/10 text-sm text-gray-500 dark:text-gray-400 text-center">
                    Origin region: <strong className="text-gray-800 dark:text-white">{product.location || 'Tamil Nadu, India'}</strong> (GPS coordinates have not been pinned by the seller yet).
                  </div>
                )}
              </div>
            )}

            {activeTab === 'reviews' && (
              <div className="space-y-8">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <h3 className="text-2xl font-black text-gray-900 dark:text-white">Verified Customer Reviews</h3>
                  <span className="text-xs text-gray-500 dark:text-gray-400">
                    Reviews are restricted to customers with a delivered order for this item.
                  </span>
                </div>

                {/* Write Review Form */}
                {isAuthenticated && ['buyer', 'customer', 'admin'].includes(userResult?.role) && (
                  <form onSubmit={handleReviewSubmit} className="bg-gray-50 dark:bg-slate-800/60 border border-gray-200 dark:border-white/10 rounded-2xl p-5 space-y-4">
                    <h4 className="font-bold text-sm text-gray-900 dark:text-white">Rate &amp; Review This Product</h4>
                    {reviewFeedback.text && (
                      <div className={`p-3 rounded-xl text-xs font-semibold ${
                        reviewFeedback.type === 'success'
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                          : 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800'
                      }`}>
                        {reviewFeedback.text}
                      </div>
                    )}
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-gray-600 dark:text-gray-300 mr-2">Rating:</span>
                      {[1, 2, 3, 4, 5].map((num) => (
                        <button
                          key={num}
                          type="button"
                          onClick={() => setReviewRating(num)}
                          className="p-1 cursor-pointer"
                        >
                          <Star
                            size={22}
                            fill={num <= reviewRating ? '#f59e0b' : 'none'}
                            className={num <= reviewRating ? 'text-amber-500' : 'text-gray-400'}
                          />
                        </button>
                      ))}
                    </div>
                    <textarea
                      rows={3}
                      value={reviewComment}
                      onChange={(e) => setReviewComment(e.target.value)}
                      placeholder="Share your feedback on produce freshness, packaging, and delivery..."
                      className="w-full rounded-xl border border-gray-300 dark:border-white/10 bg-white dark:bg-slate-900 p-3 text-sm text-gray-900 dark:text-white outline-none focus:border-primary"
                    />
                    <button
                      type="submit"
                      disabled={submittingReview}
                      className="btn-primary text-xs py-2.5 px-5"
                    >
                      {submittingReview ? 'Submitting...' : 'Submit Review'}
                    </button>
                  </form>
                )}

                {reviews.length === 0 ? (
                  <p className="text-sm text-gray-500 dark:text-gray-400">No reviews yet for this product.</p>
                ) : (
                  <div className="space-y-4">
                    {reviews.map((review, idx) => {
                      const reviewerName = review.user?.name || review.name || 'Customer';
                      return (
                        <div key={review._id || idx} className="bg-gray-50 dark:bg-slate-800/70 rounded-2xl p-5 border border-gray-100 dark:border-white/10">
                          <div className="flex items-center justify-between mb-2">
                            <div className="flex items-center gap-3">
                              <div className="w-10 h-10 rounded-full bg-primary/20 flex items-center justify-center text-primary dark:text-emerald-400 font-black text-sm">
                                {reviewerName.charAt(0).toUpperCase()}
                              </div>
                              <div>
                                <div className="font-bold text-gray-900 dark:text-white flex items-center gap-2">
                                  {reviewerName}
                                  {review.verifiedPurchase && (
                                    <span className="text-[10px] bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 rounded-full font-bold">
                                      Verified Purchase
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs text-gray-400">
                                  {review.date ? new Date(review.date).toLocaleDateString('en-IN') : ''}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-1">
                              {Array.from({ length: review.rating || 5 }, (_, i) => (
                                <Star key={i} size={14} fill="#f59e0b" className="text-amber-500" />
                              ))}
                            </div>
                          </div>
                          {review.comment && <p className="text-gray-700 dark:text-gray-300 text-sm font-medium">{review.comment}</p>}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'delivery' && (
              <div className="space-y-4">
                <h3 className="text-2xl font-black text-gray-900 dark:text-white mb-4">Delivery Information</h3>
                <div className="flex items-start gap-4 bg-gray-50 dark:bg-slate-800 rounded-2xl p-5">
                  <Truck className="text-primary dark:text-emerald-400 shrink-0 mt-0.5" size={24} />
                  <div>
                    <div className="font-bold text-gray-900 dark:text-white">Standard Delivery</div>
                    <div className="text-gray-600 dark:text-gray-300 text-sm mt-1">Delivered directly after farmer dispatch. Free delivery on orders ₹500 or above (₹50 standard fee under ₹500).</div>
                  </div>
                </div>
                <div className="flex items-start gap-4 bg-gray-50 dark:bg-slate-800 rounded-2xl p-5">
                  <Package className="text-primary dark:text-emerald-400 shrink-0 mt-0.5" size={24} />
                  <div>
                    <div className="font-bold text-gray-900 dark:text-white">Live GPS Route &amp; Proof</div>
                    <div className="text-gray-600 dark:text-gray-300 text-sm mt-1">Track live ETA and photo delivery confirmation inside your Orders dashboard.</div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default ProductDetails;
