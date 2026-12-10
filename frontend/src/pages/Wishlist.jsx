import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Heart, Trash2, ShoppingBag, Loader2, ArrowRight } from 'lucide-react';
import { fetchWishlist, removeFromWishlist, resolveMediaUrl } from '../api';
import { useCart } from '../context/CartContext';
import { useToast } from '../context/ToastContext';

const Wishlist = () => {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const { addToCart } = useCart();
  const toast = useToast();

  const loadWishlist = useCallback(async () => {
    try {
      setLoading(true);
      const { data } = await fetchWishlist();
      setItems(Array.isArray(data) ? data : []);
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(loadWishlist, 0);
    return () => clearTimeout(t);
  }, [loadWishlist]);

  const handleRemove = async (id) => {
    try {
      const { data } = await removeFromWishlist(id);
      setItems(Array.isArray(data) ? data : []);
      toast?.info('Removed from wishlist');
    } catch {
      toast?.error('Failed to remove item');
    }
  };

  if (loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <Loader2 className="animate-spin text-primary" size={36} />
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-gray-900 dark:text-white flex items-center gap-2">
            <Heart className="text-rose-500 fill-rose-500" /> My Wishlist ({items.length})
          </h1>
          <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 mt-1">
            Saved farm-fresh produce and agricultural inputs.
          </p>
        </div>
        <Link to="/products" className="text-xs sm:text-sm font-bold text-primary dark:text-emerald-400 hover:underline flex items-center gap-1">
          Browse More <ArrowRight size={14} />
        </Link>
      </div>

      {items.length === 0 ? (
        <div className="bg-white dark:bg-gray-900 rounded-3xl p-12 text-center border border-gray-200 dark:border-gray-800 space-y-4 max-w-md mx-auto">
          <Heart size={48} className="text-gray-300 mx-auto" />
          <h2 className="text-xl font-bold text-gray-900 dark:text-white">Your Wishlist is Empty</h2>
          <p className="text-xs text-gray-500 dark:text-gray-400">Tap the heart icon on any product to save it here.</p>
          <Link to="/products" className="btn-primary inline-flex text-xs">Explore Marketplace</Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {items.map((product) => (
            <div
              key={product._id}
              className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-200 dark:border-gray-800 overflow-hidden shadow-sm flex flex-col"
            >
              <Link to={`/product/${product._id}`} className="block aspect-video bg-gray-100 dark:bg-gray-800 overflow-hidden">
                <img
                  src={resolveMediaUrl(product.image) || 'https://images.unsplash.com/photo-1542838132-92c53300491e?w=400'}
                  alt={product.name}
                  className="w-full h-full object-cover"
                />
              </Link>
              <div className="p-4 flex flex-col flex-1 space-y-3">
                <div>
                  <span className="text-[10px] font-black uppercase text-primary dark:text-emerald-400">{product.category}</span>
                  <Link to={`/product/${product._id}`} className="block font-bold text-gray-900 dark:text-white hover:text-primary mt-0.5">
                    {product.name}
                  </Link>
                  <p className="text-sm font-black text-emerald-600 dark:text-emerald-400 mt-1">
                    ₹{product.price} <span className="text-xs font-medium text-gray-400">/ {product.unit}</span>
                  </p>
                </div>
                <div className="mt-auto flex gap-2 pt-2">
                  <button
                    type="button"
                    disabled={product.quantity <= 0}
                    onClick={() => {
                      addToCart(product, 1);
                      toast?.success(`${product.name} added to cart`);
                    }}
                    className="flex-1 btn-primary py-2 text-xs"
                  >
                    <ShoppingBag size={14} /> {product.quantity > 0 ? 'Add to Cart' : 'Out of Stock'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemove(product._id)}
                    className="p-2 rounded-xl border border-red-200 dark:border-red-900 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                    title="Remove from Wishlist"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default Wishlist;
