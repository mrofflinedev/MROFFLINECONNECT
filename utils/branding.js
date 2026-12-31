export async function getBrandImage() {
  try {
    const imageUrl = 'https://files.catbox.moe/hqhi3f.jpg';
    const res = await fetch(imageUrl);
    if (!res.ok) {
      console.log('⚠️ Brand image failed to load:', res.status);
      return null;
    }
    const buffer = Buffer.from(await res.arrayBuffer());
    return buffer;
  } catch (e) {
    console.log('⚠️ Brand image error:', e.message);
    return null;
  }
}
