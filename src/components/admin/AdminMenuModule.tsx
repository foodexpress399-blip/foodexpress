import React, { useState } from 'react';
import { Edit3, Loader2, Plus, Star, Trash2, Upload, X } from 'lucide-react';
import { adminApiFetch } from '../../lib/api';
import { FoodCategory, FoodItem, Restaurant } from '../../types';
import { FoodImage } from '../shared/FoodImage';

interface AdminMenuModuleProps {
  categories: FoodCategory[];
  restaurants: Restaurant[];
  foodItems: FoodItem[];
  initialRestaurantId: number | null;
  onRefresh: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export const AdminMenuModule: React.FC<AdminMenuModuleProps> = ({
  categories,
  restaurants,
  foodItems,
  initialRestaurantId,
  onRefresh,
  onNotice,
  onError,
}) => {
  const [selectedRestId, setSelectedRestId] = useState<number>(
    initialRestaurantId ?? restaurants[0]?.id ?? 1
  );

  // Category CRUD
  const [newCatName, setNewCatName] = useState('');
  const [editingCatId, setEditingCatId] = useState<number | null>(null);
  const [editingCatName, setEditingCatName] = useState('');

  // Food Item CRUD
  const [itemFormOpen, setItemFormOpen] = useState(false);
  const [editingItemId, setEditingItemId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [menuSection, setMenuSection] = useState('Signature');
  const [categoryId, setCategoryId] = useState<string>('');
  const [basePrice, setBasePrice] = useState('320');
  const [discountPercent, setDiscountPercent] = useState('0');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('/src/assets/images/dish_smash_burger_1795293018487.jpg');
  const [isVeg, setIsVeg] = useState(false);
  const [isAvailable, setIsAvailable] = useState(true);
  const [isFeatured, setIsFeatured] = useState(false);
  const [variants, setVariants] = useState<{ name: string; priceDelta: number }[]>([
    { name: 'Regular', priceDelta: 0 },
    { name: 'Large', priceDelta: 90 },
  ]);
  const [addons, setAddons] = useState<{ name: string; price: number }[]>([
    { name: 'Extra Cheese', price: 45 },
  ]);
  const [saving, setSaving] = useState(false);

  const restItems = foodItems.filter((i) => i.restaurantId === selectedRestId);

  const handleImageUpload = (file: File | null) => {
    if (!file) return;
    if (file.size > 2_000_000) {
      onError('Food image must be under 2 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setImageUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const openCreateItem = () => {
    setEditingItemId(null);
    setName('');
    setMenuSection('Signature');
    setCategoryId(String(categories[0]?.id ?? ''));
    setBasePrice('320');
    setDiscountPercent('0');
    setDescription('');
    setImageUrl('/src/assets/images/dish_smash_burger_1795293018487.jpg');
    setIsVeg(false);
    setIsAvailable(true);
    setIsFeatured(false);
    setVariants([{ name: 'Regular', priceDelta: 0 }]);
    setAddons([]);
    setItemFormOpen(true);
  };

  const openEditItem = (item: FoodItem) => {
    setEditingItemId(item.id);
    setName(item.name);
    setMenuSection(item.menuSection);
    setCategoryId(item.categoryId ? String(item.categoryId) : '');
    setBasePrice(String(item.basePrice));
    setDiscountPercent(String(item.discountPercent ?? 0));
    setDescription(item.description);
    setImageUrl(item.imageUrl);
    setIsVeg(item.isVeg);
    setIsAvailable(item.isAvailable);
    setIsFeatured(Boolean(item.isFeatured));
    setVariants(
      (item.variants || []).map((v) => ({ name: v.name, priceDelta: v.priceDelta }))
    );
    setAddons((item.addons || []).map((a) => ({ name: a.name, price: a.price })));
    setItemFormOpen(true);
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        restaurantId: selectedRestId,
        categoryId: categoryId ? Number(categoryId) : null,
        menuSection: menuSection.trim() || 'Signature',
        name: name.trim(),
        description: description.trim(),
        imageUrl,
        basePrice: Number(basePrice),
        discountPercent: Number(discountPercent) || 0,
        isVeg,
        isAvailable,
        isFeatured,
        variants: variants.filter((v) => v.name.trim()),
        addons: addons.filter((a) => a.name.trim()),
      };
      if (editingItemId) {
        await adminApiFetch(`/api/admin/menu-items/${editingItemId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        onNotice(`Updated "${name}".`);
      } else {
        await adminApiFetch('/api/admin/menu-items', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onNotice(`Added "${name}" to restaurant menu.`);
      }
      setItemFormOpen(false);
      await onRefresh();
    } catch (err: any) {
      onError(err?.message || 'Unable to save menu item.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    try {
      await adminApiFetch('/api/admin/categories', {
        method: 'POST',
        body: JSON.stringify({ name: newCatName.trim() }),
      });
      setNewCatName('');
      onNotice(`Added category "${newCatName.trim()}".`);
      await onRefresh();
    } catch (err: any) {
      onError(err?.message || 'Unable to add category.');
    }
  };

  const handleUpdateCategory = async (id: number) => {
    if (!editingCatName.trim()) return;
    try {
      await adminApiFetch(`/api/admin/categories/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: editingCatName.trim() }),
      });
      setEditingCatId(null);
      onNotice('Updated category name.');
      await onRefresh();
    } catch (err: any) {
      onError(err?.message || 'Unable to update category.');
    }
  };

  const handleDeleteCategory = async (cat: FoodCategory) => {
    try {
      await adminApiFetch(`/api/admin/categories/${cat.id}`, { method: 'DELETE' });
      onNotice(`Deleted category "${cat.name}".`);
      await onRefresh();
    } catch (err: any) {
      onError(err?.message || 'Unable to delete category.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Category Management */}
      <div className="rounded-2xl bg-white border border-zinc-200 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display font-bold text-base text-zinc-900">Food Categories</h3>
            <p className="text-xs text-zinc-500">Add, rename, or remove global platform food categories.</p>
          </div>
          <form onSubmit={handleAddCategory} className="flex gap-2">
            <input
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              placeholder="New category name..."
              className="px-3 py-1.5 rounded-xl border border-zinc-200 text-xs"
            />
            <button
              type="submit"
              className="px-3 py-1.5 rounded-xl bg-zinc-900 text-white text-xs font-semibold inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              Add
            </button>
          </form>
        </div>

        <div className="flex flex-wrap gap-2">
          {categories.map((cat) => (
            <div
              key={cat.id}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-zinc-200 bg-zinc-50 text-xs"
            >
              {editingCatId === cat.id ? (
                <>
                  <input
                    value={editingCatName}
                    onChange={(e) => setEditingCatName(e.target.value)}
                    className="w-24 px-1.5 py-0.5 rounded border border-zinc-200 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => handleUpdateCategory(cat.id)}
                    className="text-emerald-600 font-semibold"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingCatId(null)}
                    className="text-zinc-500"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </>
              ) : (
                <>
                  <span className="font-semibold text-zinc-800">{cat.name}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingCatId(cat.id);
                      setEditingCatName(cat.name);
                    }}
                    className="text-zinc-500 hover:text-zinc-900"
                    title="Rename"
                  >
                    <Edit3 className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteCategory(cat)}
                    className="text-rose-600 hover:text-rose-800"
                    title="Delete"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Restaurant Menu Items Control */}
      <div className="rounded-2xl bg-white border border-zinc-200 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-wrap">
            <h3 className="font-display font-bold text-base text-zinc-900">Restaurant Menu Items</h3>
            <select
              value={selectedRestId}
              onChange={(e) => setSelectedRestId(Number(e.target.value))}
              className="px-3 py-1.5 rounded-xl border border-zinc-200 text-xs font-semibold"
            >
              {restaurants.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.area})
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={openCreateItem}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#E21B70] hover:bg-[#c81662] text-white text-xs font-semibold"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Food Item
          </button>
        </div>

        {itemFormOpen && (
          <form onSubmit={handleSaveItem} className="rounded-xl border border-zinc-200 bg-zinc-50 p-4 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="font-display font-bold text-sm text-zinc-900">
                {editingItemId ? 'Edit Food Item' : 'Create Food Item'}
              </h4>
              <button type="button" onClick={() => setItemFormOpen(false)} className="text-zinc-500">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-zinc-600 mb-1">Dish Name *</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-600 mb-1">Price (৳) *</label>
                <input
                  type="number"
                  required
                  min="1"
                  value={basePrice}
                  onChange={(e) => setBasePrice(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-600 mb-1">Discount (%)</label>
                <input
                  type="number"
                  min="0"
                  max="80"
                  value={discountPercent}
                  onChange={(e) => setDiscountPercent(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm tabular-nums"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-600 mb-1">Category</label>
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
                >
                  <option value="">Uncategorized</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-600 mb-1">Menu Section</label>
                <input
                  value={menuSection}
                  onChange={(e) => setMenuSection(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-zinc-600 mb-1">Food Image URL / Upload</label>
                <div className="flex gap-2">
                  <input
                    value={imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                    className="flex-1 px-3 py-2 rounded-xl border border-zinc-200 text-xs"
                  />
                  <label className="px-3 py-2 rounded-xl border border-zinc-200 text-xs font-semibold cursor-pointer inline-flex items-center gap-1 shrink-0 bg-white">
                    <Upload className="w-3.5 h-3.5" />
                    Upload
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleImageUpload(e.target.files?.[0] ?? null)}
                    />
                  </label>
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-600 mb-1">Description *</label>
              <textarea
                required
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
              />
            </div>

            {/* Variants & Add-ons */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-zinc-700">Sizes / Variations</span>
                  <button
                    type="button"
                    onClick={() => setVariants([...variants, { name: '', priceDelta: 0 }])}
                    className="text-xs font-semibold text-[#E21B70]"
                  >
                    + Add Variant
                  </button>
                </div>
                {variants.map((v, idx) => (
                  <div key={idx} className="flex gap-2">
                    <input
                      value={v.name}
                      onChange={(e) =>
                        setVariants(variants.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))
                      }
                      placeholder="Variant name (e.g. Large)"
                      className="flex-1 px-2.5 py-1.5 rounded-lg border border-zinc-200 text-xs"
                    />
                    <input
                      type="number"
                      value={v.priceDelta}
                      onChange={(e) =>
                        setVariants(variants.map((x, i) => (i === idx ? { ...x, priceDelta: Number(e.target.value) } : x)))
                      }
                      placeholder="+৳"
                      className="w-20 px-2.5 py-1.5 rounded-lg border border-zinc-200 text-xs tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() => setVariants(variants.filter((_, i) => i !== idx))}
                      className="p-1.5 text-rose-600"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-zinc-700">Add-ons / Extras</span>
                  <button
                    type="button"
                    onClick={() => setAddons([...addons, { name: '', price: 30 }])}
                    className="text-xs font-semibold text-[#E21B70]"
                  >
                    + Add Extra
                  </button>
                </div>
                {addons.map((a, idx) => (
                  <div key={idx} className="flex gap-2">
                    <input
                      value={a.name}
                      onChange={(e) =>
                        setAddons(addons.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))
                      }
                      placeholder="Add-on (e.g. Extra Sauce)"
                      className="flex-1 px-2.5 py-1.5 rounded-lg border border-zinc-200 text-xs"
                    />
                    <input
                      type="number"
                      value={a.price}
                      onChange={(e) =>
                        setAddons(addons.map((x, i) => (i === idx ? { ...x, price: Number(e.target.value) } : x)))
                      }
                      placeholder="৳"
                      className="w-20 px-2.5 py-1.5 rounded-lg border border-zinc-200 text-xs tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() => setAddons(addons.filter((_, i) => i !== idx))}
                      className="p-1.5 text-rose-600"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-200">
              <div className="flex flex-wrap gap-4 text-xs">
                <label className="inline-flex items-center gap-1.5">
                  <input type="checkbox" checked={isAvailable} onChange={(e) => setIsAvailable(e.target.checked)} />
                  Available
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <input type="checkbox" checked={isFeatured} onChange={(e) => setIsFeatured(e.target.checked)} />
                  Featured Dish
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <input type="checkbox" checked={isVeg} onChange={(e) => setIsVeg(e.target.checked)} />
                  Vegetarian
                </label>
              </div>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-xl bg-[#E21B70] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {editingItemId ? 'Save Dish' : 'Add Dish'}
              </button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {restItems.map((item) => (
            <div
              key={item.id}
              className="flex gap-3 p-3 rounded-xl border border-zinc-200 bg-white items-start"
            >
              <FoodImage
                src={item.imageUrl}
                alt={item.name}
                className="w-16 h-16 rounded-lg object-cover shrink-0"
              />
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm text-zinc-900 truncate flex items-center gap-1">
                    {item.name}
                    {item.isFeatured && <Star className="w-3 h-3 text-amber-500 fill-amber-500" />}
                  </span>
                  <span className="font-bold text-sm text-zinc-900 tabular-nums shrink-0">
                    ৳{item.basePrice}
                    {item.discountPercent ? ` (-${item.discountPercent}%)` : ''}
                  </span>
                </div>
                <p className="text-xs text-zinc-500 line-clamp-1 mt-0.5">{item.description}</p>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={async () => {
                      await adminApiFetch(`/api/admin/menu-items/${item.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ isAvailable: !item.isAvailable }),
                      });
                      await onRefresh();
                    }}
                    className={`font-semibold ${item.isAvailable ? 'text-emerald-600' : 'text-rose-600'}`}
                  >
                    {item.isAvailable ? 'In Stock' : 'Out of Stock'}
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditItem(item)}
                    className="font-semibold text-zinc-700 hover:underline"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await adminApiFetch(`/api/admin/menu-items/${item.id}`, { method: 'DELETE' });
                      onNotice(`Deleted "${item.name}".`);
                      await onRefresh();
                    }}
                    className="font-semibold text-rose-600 hover:underline"
                  >
                    Delete
                  </button>
                </div>
              </div>
            </div>
          ))}
          {restItems.length === 0 && (
            <div className="col-span-full py-8 text-center text-xs text-zinc-500">
              No menu items yet for this restaurant. Click "Add Food Item" to build its menu.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
