import { createContext, useContext, useState, useEffect, useCallback } from 'react';

const CartContext = createContext();

export const useCart = () => useContext(CartContext);

const readSavedCart = () => {
  try {
    const saved = localStorage.getItem('cart');
    const parsed = saved ? JSON.parse(saved) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const CartProvider = ({ children }) => {
  const [cart, setCart] = useState(readSavedCart);

  useEffect(() => {
    try {
      localStorage.setItem('cart', JSON.stringify(cart));
    } catch {
      // ignore storage errors
    }
  }, [cart]);

  useEffect(() => {
    const handleLogout = () => {
      setCart([]);
    };
    const handleLogin = () => {
      setCart(readSavedCart());
    };
    window.addEventListener('fc:logout', handleLogout);
    window.addEventListener('fc:login', handleLogin);
    return () => {
      window.removeEventListener('fc:logout', handleLogout);
      window.removeEventListener('fc:login', handleLogin);
    };
  }, []);

  const addToCart = useCallback((product, quantity = 1) => {
    const prodId = product._id || product.id;
    const stockLimit =
      typeof product.availableStock === 'number'
        ? product.availableStock
        : typeof product.quantity === 'number'
          ? product.quantity
          : 999;

    setCart((prevCart) => {
      const existing = prevCart.find((item) => (item._id || item.id) === prodId);
      if (existing) {
        const nextQty = Math.min(stockLimit, Math.max(0, existing.quantity + quantity));
        if (nextQty <= 0) {
          return prevCart.filter((item) => (item._id || item.id) !== prodId);
        }
        return prevCart.map((item) =>
          (item._id || item.id) === prodId ? { ...item, quantity: nextQty, availableStock: stockLimit } : item
        );
      }
      if (quantity <= 0 || stockLimit <= 0) return prevCart;
      return [
        ...prevCart,
        {
          ...product,
          id: prodId,
          availableStock: stockLimit,
          quantity: Math.min(stockLimit, quantity)
        }
      ];
    });
  }, []);

  const updateCartQuantity = useCallback((productId, newQuantity) => {
    setCart((prevCart) => {
      if (newQuantity <= 0) {
        return prevCart.filter((item) => (item._id || item.id) !== productId);
      }
      return prevCart.map((item) => {
        if ((item._id || item.id) !== productId) return item;
        const stockLimit = typeof item.availableStock === 'number' ? item.availableStock : 999;
        return { ...item, quantity: Math.min(stockLimit, Math.max(1, newQuantity)) };
      });
    });
  }, []);

  const removeFromCart = useCallback((productId) => {
    setCart((prevCart) => prevCart.filter((item) => (item._id || item.id) !== productId));
  }, []);

  const clearCart = useCallback(() => setCart([]), []);

  const totalItems = cart.reduce((total, item) => total + item.quantity, 0);

  return (
    <CartContext.Provider
      value={{ cart, addToCart, updateCartQuantity, removeFromCart, clearCart, totalItems }}
    >
      {children}
    </CartContext.Provider>
  );
};
