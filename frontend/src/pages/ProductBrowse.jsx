import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import ProductCard from '../components/ProductCard';
import { Search, ShoppingBag, ChevronDown, ArrowUpDown, AlertCircle, ChevronLeft, ChevronRight } from 'lucide-react';
import { fetchProducts, fetchCategories } from '../api';
import socket from '../socket';

const SkeletonCard = () => (
  <div className="bg-white dark:bg-gray-800 rounded-xl sm:rounded-2xl p-3 sm:p-4 border border-slate-100 dark:border-gray-700 space-y-3 animate-pulse">
    <div className="aspect-square bg-slate-100 dark:bg-gray-700 rounded-lg sm:rounded-xl" />
    <div className="space-y-2">
      <div className="h-4 bg-slate-100 dark:bg-gray-700 rounded w-2/3" />
      <div className="h-3 bg-slate-100 dark:bg-gray-700 rounded w-1/2" />
    </div>
    <div className="pt-2 flex justify-between items-center">
      <div className="h-5 bg-slate-100 dark:bg-gray-700 rounded w-1/3" />
      <div className="h-8 w-16 bg-slate-100 dark:bg-gray-700 rounded-lg" />
    </div>
  </div>
);

const FALLBACK_CATEGORIES = [
  'Vegetables', 'Fruits', 'Spices', 'Grains', 'Dairy',
  'Seeds', 'Fertilizers', 'Crop Protection', 'Irrigation', 'Tools', 'Farming Equip', 'Organic', 'Specialty'
];

const PRICE_RANGES = [
  { label: 'All Prices' },
  { label: 'Under ₹50', maxPrice: 50 },
  { label: 'Under ₹200', maxPrice: 200 },
  { label: 'Under ₹500', maxPrice: 500 },
  { label: '₹500+', minPrice: 500 },
];

const SORT_OPTIONS = [
  { label: 'Newest First', value: 'newest' },
  { label: 'Price: Low to High', value: 'price_asc' },
  { label: 'Price: High to Low', value: 'price_desc' },
  { label: 'Top Rated', value: 'rating' },
];

const CATEGORY_IMAGES = {
  All: '/images/farmer_harvesting.png',
  Vegetables: '/images/vegetables.png',
  Fruits: '/images/fruits.png',
  Spices: '/images/spices.png',
  Grains: '/images/grains.png',
  Dairy: '/images/dairy.png',
  Seeds: '/images/grains.png',
  Fertilizers: '/images/farmer_harvesting.png',
  'Crop Protection': '/images/vegetables.png',
  Tools: '/images/farmer_harvesting.png',
  Irrigation: '/images/farmer_harvesting.png',
  'Farming Equip': '/images/farmer_harvesting.png',
  Organic: '/images/vegetables.png',
  Specialty: '/images/spices.png',
};

const ProductBrowse = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const urlCategory = searchParams.get('category') || 'All';
  const urlSearch = searchParams.get('search') || '';

  const [categoryList, setCategoryList] = useState(['All', ...FALLBACK_CATEGORIES]);
  const [categoryImages, setCategoryImages] = useState(CATEGORY_IMAGES);
  const [products, setProducts] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [searchQuery, setSearchQuery] = useState(urlSearch);
  const [priceRange, setPriceRange] = useState(0);
  const [sortBy, setSortBy] = useState('newest');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);

  // Keep search input synchronized if navigated here via Navbar search
  useEffect(() => {
    const t = setTimeout(() => {
      setSearchQuery(urlSearch);
      setPage(1);
    }, 0);
    return () => clearTimeout(t);
  }, [urlSearch]);

  // Load admin-managed categories from MongoDB
  useEffect(() => {
    fetchCategories()
      .then(({ data }) => {
        if (Array.isArray(data) && data.length > 0) {
          const names = data.map((c) => c.name);
          const merged = ['All', ...Array.from(new Set([...names, ...FALLBACK_CATEGORIES]))];
          setCategoryList(merged);
          const imgMap = { ...CATEGORY_IMAGES };
          data.forEach((c) => {
            if (c.image) imgMap[c.name] = c.image;
          });
          setCategoryImages(imgMap);
        }
      })
      .catch(() => {});
  }, []);

  const selectedCategory = urlCategory && categoryList.includes(urlCategory) ? urlCategory : 'All';

  const handleCategorySelect = (category) => {
    const newParams = new URLSearchParams(searchParams);
    if (category === 'All') {
      newParams.delete('category');
    } else {
      newParams.set('category', category);
    }
    setSearchParams(newParams);
    setPage(1);
  };

  const clearAllFilters = () => {
    setSearchQuery('');
    setPriceRange(0);
    setSortBy('newest');
    setPage(1);
    const newParams = new URLSearchParams(searchParams);
    newParams.delete('category');
    newParams.delete('search');
    setSearchParams(newParams);
  };

  const activePriceRange = PRICE_RANGES[priceRange] || PRICE_RANGES[0];
  const minPriceVal = activePriceRange.minPrice;
  const maxPriceVal = activePriceRange.maxPrice;

  useEffect(() => {
    let active = true;
    const loadProducts = async () => {
      try {
        setLoading(true);
        setError('');
        const params = { page, limit: 12, sortBy };
        if (selectedCategory !== 'All') params.category = selectedCategory;
        if (searchQuery.trim()) params.search = searchQuery.trim();
        if (minPriceVal !== undefined) params.minPrice = minPriceVal;
        if (maxPriceVal !== undefined) params.maxPrice = maxPriceVal;

        const { data } = await fetchProducts(params);
        if (!active) return;

        if (Array.isArray(data)) {
          setProducts(data);
          setTotalCount(data.length);
          setTotalPages(1);
        } else {
          setProducts(Array.isArray(data?.products) ? data.products : []);
          setTotalCount(data?.total ?? 0);
          setTotalPages(Math.max(1, data?.pages || 1));
        }
      } catch (err) {
        if (!active) return;
        setError(err.response?.data?.message || 'Unable to load products from the marketplace server.');
        setProducts([]);
        setTotalCount(0);
        setTotalPages(1);
      } finally {
        if (active) setLoading(false);
      }
    };

    const timeoutId = setTimeout(loadProducts, 200);

    const handleProductChange = () => setRefreshTick((n) => n + 1);
    socket.on('product_created', handleProductChange);
    socket.on('product_stock_updated', handleProductChange);
    socket.on('product_deleted', handleProductChange);

    return () => {
      active = false;
      clearTimeout(timeoutId);
      socket.off('product_created', handleProductChange);
      socket.off('product_stock_updated', handleProductChange);
      socket.off('product_deleted', handleProductChange);
    };
  }, [page, sortBy, selectedCategory, searchQuery, minPriceVal, maxPriceVal, refreshTick]);

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-6 sm:py-10 md:py-12 space-y-5 sm:space-y-8 animate-in fade-in duration-300">

      <div className="space-y-1 sm:space-y-2">
        <h1 className="text-2xl sm:text-4xl md:text-5xl font-black text-gray-900 dark:text-white tracking-tight">
          Fresh <span className="text-primary dark:text-emerald-500">Marketplace</span>
        </h1>
        <p className="text-gray-500 dark:text-gray-400 text-xs sm:text-sm md:text-base max-w-2xl">
          Browse verified fresh organic produce and agricultural supplies directly from verified farmers.
        </p>
      </div>

      {/* Search + Filter Bar */}
      <div className="bg-white dark:bg-gray-800 border border-slate-200/90 dark:border-gray-700 rounded-2xl shadow-sm p-3 sm:p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
          <div className="relative sm:col-span-2 lg:col-span-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" size={17} />
            <input
              id="product-search"
              type="text"
              placeholder="Search products, seeds, produce..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              className="w-full bg-gray-50 dark:bg-gray-900 border border-slate-200 dark:border-gray-700 pl-10 pr-3 py-2.5 rounded-xl text-xs sm:text-sm text-gray-800 dark:text-gray-100 focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
            />
          </div>

          <div className="relative">
            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" size={15} />
            <select
              id="category-filter"
              value={selectedCategory}
              onChange={(e) => handleCategorySelect(e.target.value)}
              className="appearance-none bg-gray-50 dark:bg-gray-900 border border-slate-200 dark:border-gray-700 px-3.5 py-2.5 pr-8 rounded-xl text-xs sm:text-sm text-gray-700 dark:text-gray-200 font-medium focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all cursor-pointer w-full"
            >
              {categoryList.map((cat) => (
                <option key={cat} value={cat}>{cat === 'All' ? 'All Categories' : cat}</option>
              ))}
            </select>
          </div>

          <div className="relative">
            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" size={15} />
            <select
              id="price-filter"
              value={priceRange}
              onChange={(e) => {
                setPriceRange(Number(e.target.value));
                setPage(1);
              }}
              className="appearance-none bg-gray-50 dark:bg-gray-900 border border-slate-200 dark:border-gray-700 px-3.5 py-2.5 pr-8 rounded-xl text-xs sm:text-sm text-gray-700 dark:text-gray-200 font-medium focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all cursor-pointer w-full"
            >
              {PRICE_RANGES.map((range, idx) => (
                <option key={idx} value={idx}>{range.label}</option>
              ))}
            </select>
          </div>

          <div className="relative">
            <ArrowUpDown className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" size={14} />
            <select
              id="sort-select"
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value);
                setPage(1);
              }}
              className="appearance-none bg-gray-50 dark:bg-gray-900 border border-slate-200 dark:border-gray-700 pl-8.5 pr-8 py-2.5 rounded-xl text-xs sm:text-sm text-gray-700 dark:text-gray-200 font-medium focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all cursor-pointer w-full"
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" size={15} />
          </div>
        </div>

        {(searchQuery || selectedCategory !== 'All' || priceRange !== 0 || sortBy !== 'newest') && (
          <div className="flex flex-wrap items-center gap-2 mt-3 pt-3 border-t border-slate-100 dark:border-gray-700 text-xs">
            {searchQuery && (
              <span className="inline-flex items-center gap-1 bg-primary/10 dark:bg-primary/20 text-primary dark:text-emerald-400 font-semibold px-2.5 py-1 rounded-full">
                "{searchQuery}"
                <button onClick={() => setSearchQuery('')} className="hover:text-red-500 ml-1">×</button>
              </span>
            )}
            {selectedCategory !== 'All' && (
              <span className="inline-flex items-center gap-1 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-semibold px-2.5 py-1 rounded-full border border-emerald-200 dark:border-emerald-800">
                {selectedCategory}
                <button onClick={() => handleCategorySelect('All')} className="hover:text-red-500 ml-1">×</button>
              </span>
            )}
            {priceRange !== 0 && (
              <span className="inline-flex items-center gap-1 bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 font-semibold px-2.5 py-1 rounded-full border border-amber-200 dark:border-amber-800">
                {PRICE_RANGES[priceRange].label}
                <button onClick={() => setPriceRange(0)} className="hover:text-red-500 ml-1">×</button>
              </span>
            )}
            <button
              onClick={clearAllFilters}
              className="text-xs text-gray-500 hover:text-red-500 underline font-medium ml-auto cursor-pointer"
            >
              Clear All Filters
            </button>
            <span className="text-[11px] text-gray-400 font-medium">({totalCount} items)</span>
          </div>
        )}
      </div>

      {/* Category Circles Carousel */}
      <div className="flex items-center space-x-4 sm:space-x-6 overflow-x-auto pb-3 pt-1 no-scrollbar px-1">
        {categoryList.map((cat) => (
          <button
            key={cat}
            onClick={() => handleCategorySelect(cat)}
            className="flex flex-col items-center gap-2 group shrink-0 cursor-pointer focus:outline-none"
          >
            <div className={`w-15 h-15 sm:w-20 sm:h-20 rounded-full overflow-hidden shadow-sm transition-all duration-300 p-0.5 ${
              selectedCategory === cat
                ? 'ring-3 ring-primary dark:ring-emerald-400 ring-offset-2 scale-105'
                : 'ring-1 ring-slate-200 dark:ring-gray-700 group-hover:ring-primary/50'
            }`}>
              <img
                src={categoryImages[cat] || CATEGORY_IMAGES.All}
                alt={cat}
                className="w-full h-full object-cover rounded-full group-hover:scale-105 transition-transform"
                onError={(e) => {
                  e.target.onerror = null;
                  e.target.src = CATEGORY_IMAGES.All;
                }}
              />
            </div>
            <span className={`font-bold text-[11px] sm:text-xs uppercase tracking-wide transition-colors ${
              selectedCategory === cat
                ? 'text-primary dark:text-emerald-400'
                : 'text-gray-600 dark:text-gray-300 group-hover:text-primary'
            }`}>
              {cat}
            </span>
          </button>
        ))}
      </div>

      {error && (
        <div className="bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 rounded-2xl p-4 text-xs sm:text-sm text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle size={18} />
            <span>{error}</span>
          </div>
          <button onClick={() => setRefreshTick((n) => n + 1)} className="font-bold underline cursor-pointer">Retry</button>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5 sm:gap-5 md:gap-6">
          {Array.from({ length: 8 }).map((_, idx) => (
            <SkeletonCard key={idx} />
          ))}
        </div>
      ) : products.length > 0 ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5 sm:gap-5 md:gap-6">
            {products.map((product) => (
              <ProductCard key={product._id || product.id} product={product} />
            ))}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-3 pt-4">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
                className="px-3.5 py-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs font-bold disabled:opacity-40 flex items-center gap-1 cursor-pointer"
              >
                <ChevronLeft size={14} /> Previous
              </button>
              <span className="text-xs font-bold text-gray-600 dark:text-gray-300">
                Page {page} of {totalPages}
              </span>
              <button
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages}
                className="px-3.5 py-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs font-bold disabled:opacity-40 flex items-center gap-1 cursor-pointer"
              >
                Next <ChevronRight size={14} />
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="py-16 sm:py-24 text-center space-y-4 max-w-md mx-auto">
          <div className="bg-slate-50 dark:bg-gray-800 w-20 h-20 rounded-full flex items-center justify-center text-slate-300 mx-auto">
            <ShoppingBag size={40} />
          </div>
          <h3 className="text-xl font-bold text-gray-900 dark:text-white">No Products Found</h3>
          <p className="text-gray-500 text-xs sm:text-sm">
            We couldn't find any products matching your filters in "{selectedCategory}".
          </p>
          <button
            onClick={clearAllFilters}
            className="mt-2 px-5 py-2.5 bg-primary hover:bg-[#0c4a29] text-white rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer"
          >
            Clear All Filters
          </button>
        </div>
      )}
    </div>
  );
};

export default ProductBrowse;
