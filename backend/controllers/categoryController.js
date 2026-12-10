import Category from '../models/Category.js';
import Product from '../models/Product.js';
import { logAdminAction } from './adminController.js';

const DEFAULT_CATEGORIES = [
  { name: 'Vegetables', slug: 'vegetables', type: 'Produce', description: 'Fresh farm vegetables' },
  { name: 'Fruits', slug: 'fruits', type: 'Produce', description: 'Seasonal orchard fruits' },
  { name: 'Spices', slug: 'spices', type: 'Produce', description: 'Authentic spices and herbs' },
  { name: 'Grains', slug: 'grains', type: 'Produce', description: 'Rice, wheat, millets and pulses' },
  { name: 'Dairy', slug: 'dairy', type: 'Produce', description: 'Pure farm milk, ghee and paneer' },
  { name: 'Seeds', slug: 'seeds', type: 'AgriInput', description: 'Certified high-yield crop seeds' },
  { name: 'Fertilizers', slug: 'fertilizers', type: 'AgriInput', description: 'Nutrients and organic fertilizers' },
  { name: 'Crop Protection', slug: 'crop-protection', type: 'AgriInput', description: 'Pest and disease care' },
  { name: 'Tools', slug: 'tools', type: 'AgriInput', description: 'Hand tools and garden implements' },
  { name: 'Irrigation', slug: 'irrigation', type: 'AgriInput', description: 'Drip and sprinkler systems' },
  { name: 'Farming Equip', slug: 'farming-equip', type: 'AgriInput', description: 'Modern farm equipment' },
  { name: 'Organic', slug: 'organic', type: 'AgriInput', description: 'Certified bio-organic inputs' },
  { name: 'Specialty', slug: 'specialty', type: 'AgriInput', description: 'Traps and specialty agri items' }
];

export const ensureDefaultCategories = async () => {
  const count = await Category.countDocuments();
  if (count === 0) {
    await Category.insertMany(DEFAULT_CATEGORIES, { ordered: false }).catch(() => {});
  }
};

export const getCategories = async (req, res) => {
  try {
    await ensureDefaultCategories();
    const includeInactive = req.query.includeInactive === 'true';
    const filter = includeInactive ? {} : { isActive: true };
    const categories = await Category.find(filter).sort({ type: 1, name: 1 });
    res.status(200).json(categories);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const createCategory = async (req, res) => {
  const { name, description, type, image } = req.body;
  try {
    if (!name || !name.trim()) {
      return res.status(400).json({ message: 'Category name is required.' });
    }
    const cleanName = name.trim();
    const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

    const existing = await Category.findOne({ $or: [{ name: new RegExp(`^${cleanName}$`, 'i') }, { slug }] });
    if (existing) {
      return res.status(400).json({ message: 'Category already exists.' });
    }

    const created = await Category.create({
      name: cleanName,
      slug,
      description: description ? String(description).trim() : '',
      image: image ? String(image).trim() : '',
      type: ['Produce', 'AgriInput'].includes(type) ? type : 'Produce',
      isActive: true
    });

    await logAdminAction(req, 'CREATE_CATEGORY', 'Category', created._id, { name: created.name });
    res.status(201).json(created);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const updateCategory = async (req, res) => {
  const { id } = req.params;
  const { name, description, type, image, isActive } = req.body;
  try {
    const category = await Category.findById(id);
    if (!category) return res.status(404).json({ message: 'Category not found.' });

    const oldName = category.name;
    if (name && name.trim()) {
      category.name = name.trim();
      category.slug = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    }
    if (description !== undefined) category.description = String(description).trim();
    if (type && ['Produce', 'AgriInput'].includes(type)) category.type = type;
    if (image !== undefined) category.image = String(image).trim();
    if (isActive !== undefined) category.isActive = Boolean(isActive);

    await category.save();

    if (name && name.trim() !== oldName) {
      await Product.updateMany({ category: oldName }, { $set: { category: category.name } });
    }

    await logAdminAction(req, 'UPDATE_CATEGORY', 'Category', id, { name: category.name });
    res.status(200).json(category);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const deleteCategory = async (req, res) => {
  const { id } = req.params;
  try {
    const category = await Category.findById(id);
    if (!category) return res.status(404).json({ message: 'Category not found.' });

    const linkedCount = await Product.countDocuments({ category: category.name });
    if (linkedCount > 0) {
      return res.status(400).json({
        message: `Cannot delete category "${category.name}" because ${linkedCount} product(s) are using it.`
      });
    }

    await Category.findByIdAndDelete(id);
    await logAdminAction(req, 'DELETE_CATEGORY', 'Category', id, { name: category.name });
    res.status(200).json({ message: 'Category deleted successfully.' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
