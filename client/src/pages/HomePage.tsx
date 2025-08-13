import React, { useState, useCallback } from 'react';
import StepIndicator, { Step } from '../components/common/StepIndicator';
import Button from '../components/common/Button';
import Input from '../components/common/Input';
import Header from '../components/layout/Header';
import { useAuth } from '../context/AuthContext';
import './HomePage.css';

interface ScrapedImage {
  url: string;
  selected: boolean;
}

interface VideoCreationData {
  images: string[];
  duration: number;
  format: '9:16' | '1:1' | '16:9';
}

const HomePage: React.FC = () => {
  // Auth context
  const { user, canCreateVideo } = useAuth();

  // Form state
  const [url, setUrl] = useState('');
  const [cssClass, setCssClass] = useState('');
  const [excludeSelectors, setExcludeSelectors] = useState<string[]>([]);
  const [excludeInput, setExcludeInput] = useState('');

  // App state
  const [currentStep, setCurrentStep] = useState(1);
  const [isLoading, setIsLoading] = useState(false);
  const [images, setImages] = useState<ScrapedImage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Video creation state
  const [videoFormat, setVideoFormat] = useState<'9:16' | '1:1' | '16:9'>('9:16');
  const [duration, setDuration] = useState(2);
  const [videoCreating, setVideoCreating] = useState(false);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);

  const API_URL = process.env.REACT_APP_API_URL || 'http://localhost:3001';

  // Steps configuration
  const steps: Step[] = [
    {
      id: 'find-images',
      title: 'Find Images',
      number: 1,
      status: currentStep === 1 ? 'active' : currentStep > 1 ? 'completed' : 'pending',
    },
    {
      id: 'create-video',
      title: 'Create Video',
      number: 2,
      status: currentStep === 2 ? 'active' : currentStep > 2 ? 'completed' : 'pending',
    },
  ];

  // Handle exclude selector input
  const handleExcludeSelectorKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if ((e.key === 'Enter' || e.key === ',') && excludeInput.trim()) {
      e.preventDefault();
      const selectors = excludeInput.split(',').map(s => s.trim()).filter(s => s);
      setExcludeSelectors(prev => [...prev, ...selectors]);
      setExcludeInput('');
    }
    
    if (e.key === 'Backspace' && !excludeInput && excludeSelectors.length > 0) {
      setExcludeSelectors(prev => prev.slice(0, -1));
    }
  };

  const removeExcludeSelector = (index: number) => {
    setExcludeSelectors(prev => prev.filter((_, i) => i !== index));
  };

  // Handle image scraping
  const handleScrapeImages = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError(null);
    setSuccess(null);
    setVideoUrl(null);

    console.log('Starting image scrape for:', url);
    console.log('API_URL:', API_URL);

    try {
      const response = await fetch(`${API_URL}/api/scrape-images`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(user ? { 'Authorization': `Bearer ${localStorage.getItem('token')}` } : {}),
        },
        body: JSON.stringify({
          url,
          cssClass: cssClass || undefined,
          excludeClass: excludeSelectors.join(', ') || undefined,
        }),
      });

      const data = await response.json();
      console.log('API Response:', data);
      console.log('Response status:', response.status);

      if (response.ok) {
        console.log('Images found:', data.images);
        const imageObjects = data.images.map((url: string) => ({ url, selected: true }));
        console.log('Setting images to:', imageObjects);
        setImages(imageObjects);
        setCurrentStep(2);
        setSuccess(`Found ${data.images.length} images. Select the ones you want in your video.`);
      } else {
        console.error('API Error:', data);
        throw new Error(data.error || 'Failed to scrape images');
      }
    } catch (err) {
      console.error('Scraping error:', err);
      setError(err instanceof Error ? err.message : 'Failed to scrape images');
    } finally {
      setIsLoading(false);
    }
  }, [API_URL, url, cssClass, excludeSelectors, user]);

  // Handle image selection toggle
  const toggleImageSelection = (index: number) => {
    setImages(prev => prev.map((img, i) => 
      i === index ? { ...img, selected: !img.selected } : img
    ));
  };

  // Handle select all/deselect all
  const selectAllImages = () => {
    setImages(prev => prev.map(img => ({ ...img, selected: true })));
  };

  const deselectAllImages = () => {
    setImages(prev => prev.map(img => ({ ...img, selected: false })));
  };

  // Handle video creation
  const handleCreateVideo = useCallback(async () => {
    const selectedImages = images.filter(img => img.selected).map(img => img.url);
    
    if (selectedImages.length === 0) {
      setError('Please select at least one image to create a video.');
      return;
    }

    // Check subscription limits for authenticated users
    if (user && !canCreateVideo()) {
      setError(`Monthly video limit reached (${user.subscriptionLimits.videosPerMonth} videos). Upgrade to Pro for unlimited videos.`);
      return;
    }

    setVideoCreating(true);
    setError(null);
    setSuccess(null);
    setVideoUrl(null);

    try {
      const videoData: VideoCreationData = {
        images: selectedImages,
        duration,
        format: videoFormat,
      };

      const response = await fetch(`${API_URL}/api/create-video`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(user ? { 'Authorization': `Bearer ${localStorage.getItem('token')}` } : {}),
        },
        body: JSON.stringify(videoData),
      });

      const data = await response.json();
      console.log('Video creation response:', data);

      if (response.ok) {
        setVideoUrl(data.videoUrl);
        setSuccess(`Success! Created video from ${selectedImages.length} images.`);
      } else {
        throw new Error(data.error || 'Failed to create video');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create video');
    } finally {
      setVideoCreating(false);
    }
  }, [API_URL, images, duration, videoFormat, user, canCreateVideo]);

  // Handle back to form
  const handleBackToForm = () => {
    setCurrentStep(1);
    setImages([]);
    setError(null);
    setSuccess(null);
    setVideoUrl(null);
  };

  const selectedCount = images.filter(img => img.selected).length;

  // Debug logging
  console.log('Current images state:', images);
  console.log('Images length:', images.length);
  console.log('Should show preview:', images.length > 0);

  return (
    <div className="homepage">
      <Header />
      <div className={`container ${images.length > 0 ? 'expanded' : ''}`}>
        {/* Header */}
        <div className="header">
          <p className="subtitle" style={{ fontSize: '1.15rem' }}>Turn your blog post images into social media videos</p>
          <StepIndicator steps={steps} />
        </div>

        <div className={`main-content ${images.length > 0 ? 'expanded' : ''}`}>
          {/* Form Section */}
          <div className="form-section">
            {currentStep === 1 ? (
              <form onSubmit={handleScrapeImages}>
                <Input
                  id="url"
                  type="url"
                  label="Page URL"
                  placeholder="https://example.com/gallery"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  required
                  helpText="Enter the full URL of the page containing images"
                />

                <Input
                  id="cssClass"
                  type="text"
                  label="Include CSS Selector (Optional)"
                  placeholder=".gallery-container or #photos"
                  value={cssClass}
                  onChange={(e) => setCssClass(e.target.value)}
                  helpText="Target specific images by entering a CSS class or ID selector. Leave empty to capture all images."
                />

                <div className="form-group">
                  <label htmlFor="excludeClassInput">Exclude CSS Selectors (Optional)</label>
                  <div className="tag-input-container">
                    {excludeSelectors.map((selector, index) => (
                      <div key={index} className="tag">
                        <span>{selector}</span>
                        <button
                          type="button"
                          className="tag-remove"
                          onClick={() => removeExcludeSelector(index)}
                          aria-label={`Remove ${selector}`}
                        >
                          ×
                        </button>
                      </div>
                    ))}
                    <input
                      type="text"
                      className="tag-input"
                      id="excludeClassInput"
                      placeholder="Type selector and press Enter (e.g., .logo, #ad)"
                      value={excludeInput}
                      onChange={(e) => setExcludeInput(e.target.value)}
                      onKeyDown={handleExcludeSelectorKeyDown}
                    />
                  </div>
                  <p className="help-text">Add multiple CSS selectors to exclude. Press Enter or comma to add each selector.</p>
                </div>

                <Button type="submit" loading={isLoading} disabled={!url.trim()}>
                  Find Images
                </Button>
              </form>
            ) : (
              <div className="video-creation-form">
                <div className="form-group">
                  <label htmlFor="videoFormat">Video Format</label>
                  <select
                    id="videoFormat"
                    value={videoFormat}
                    onChange={(e) => setVideoFormat(e.target.value as '9:16' | '1:1' | '16:9')}
                    className="format-selector"
                  >
                    <option value="9:16">9:16 (Portrait) - Instagram Reels & TikTok</option>
                    <option value="1:1">1:1 (Square) - Instagram Posts & Facebook</option>
                    <option value="16:9">16:9 (Widescreen) - YouTube & Twitter</option>
                  </select>
                  <p className="help-text">Choose the aspect ratio for your target platform</p>
                </div>

                <div className="form-group">
                  <label htmlFor="imageDuration">Image Duration: {duration} seconds</label>
                  <input
                    type="range"
                    id="imageDuration"
                    min="1"
                    max="5"
                    value={duration}
                    onChange={(e) => setDuration(parseInt(e.target.value))}
                    className="duration-slider"
                  />
                  <div className="duration-labels">
                    {[1, 2, 3, 4, 5].map((dur) => (
                      <span
                        key={dur}
                        className={`duration-label ${duration === dur ? 'active' : ''}`}
                        onClick={() => setDuration(dur)}
                      >
                        {dur}s
                      </span>
                    ))}
                  </div>
                  <p className="help-text">Choose how long each image displays in your video</p>
                </div>

                <Button
                  onClick={handleCreateVideo}
                  loading={videoCreating}
                  disabled={selectedCount === 0}
                >
                  Create Video ({selectedCount} images)
                </Button>
                
                <Button
                  variant="secondary"
                  onClick={handleBackToForm}
                  style={{ marginTop: '10px' }}
                >
                  Back to Form
                </Button>

                {videoUrl && (
                  <div className="video-download-section" style={{ marginTop: '20px' }}>
                    <Button 
                      variant="primary"
                      onClick={async () => {
                        try {
                          const response = await fetch(`${API_URL}${videoUrl}`);
                          const blob = await response.blob();
                          const url = window.URL.createObjectURL(blob);
                          const link = document.createElement('a');
                          link.href = url;
                          link.download = videoUrl.split('/').pop() || 'video.mp4';
                          document.body.appendChild(link);
                          link.click();
                          document.body.removeChild(link);
                          window.URL.revokeObjectURL(url);
                        } catch (err) {
                          console.error('Download failed:', err);
                        }
                      }}
                    >
                      📥 Download Video
                    </Button>
                    <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', marginTop: '10px' }}>
                      Your video is ready for download!
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Status Messages */}
            {error && (
              <div className="status error" role="alert">
                {error}
              </div>
            )}
            
            {success && (
              <div className="status success" role="status">
                {success}
              </div>
            )}

          </div>

          {/* Preview Section */}
          {images.length > 0 && (
            <div className="preview-section active">
              <div className="preview-header">
                <div className="preview-title">
                  <span>Found Images</span>
                  <span className="image-count">{selectedCount} of {images.length} selected</span>
                </div>
                <div className="preview-actions">
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={selectAllImages}
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={deselectAllImages}
                  >
                    Deselect All
                  </button>
                </div>
              </div>
              
              <div className="image-grid">
                {images.map((image, index) => (
                  <div
                    key={index}
                    className={`image-item ${image.selected ? 'selected' : ''}`}
                    onClick={() => toggleImageSelection(index)}
                  >
                    <img src={image.url} alt={`Image ${index + 1}`} loading="lazy" />
                    <div className="select-checkbox">
                      {image.selected && '✓'}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default HomePage;