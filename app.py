import os
import uuid
import logging
import subprocess
import numpy as np
import librosa
import joblib
from flask import Flask, request, jsonify, send_from_directory
from werkzeug.utils import secure_filename

# Configure logging
logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

# Serve React App from 'dist' folder
app = Flask(__name__, static_folder='dist', static_url_path='')

# Configuration
app.config['MAX_CONTENT_LENGTH'] = 10 * 1024 * 1024  # 10 MB max file size
ALLOWED_EXTENSIONS = {'wav', 'mp3', 'm4a', 'opus', 'webm'}
UPLOAD_FOLDER = 'temp_uploads'
os.makedirs(UPLOAD_FOLDER, exist_ok=True)

# Load Stage 1 Models
try:
    # Updated filenames as per user request
    deepfake_model = joblib.load('deepfake_detector_svm (2).pkl')
    deepfake_scaler = joblib.load('scaler (2).pkl')
    MODELS_LOADED = True
    logger.info("Stage 1 Deepfake models loaded successfully.")
except Exception as e:
    logger.warning(f"Could not load Stage 1 models: {e}. Running in mock mode for demonstration.")
    MODELS_LOADED = False

def allowed_file(filename):
    return '.' in filename and filename.rsplit('.', 1)[1].lower() in ALLOWED_EXTENSIONS

def convert_to_wav(input_path, output_path):
    """Converts unsupported audio formats to WAV using FFMPEG."""
    try:
        command = ['ffmpeg', '-y', '-i', input_path, '-ar', '16000', '-ac', '1', output_path]
        subprocess.run(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True)
        return True
    except subprocess.CalledProcessError as e:
        logger.error(f"FFMPEG conversion failed: {e.stderr.decode('utf-8')}")
        return False
    except Exception as e:
        logger.error(f"FFMPEG execution error: {e}")
        return False

def extract_features(file_path):
    """
    Stage 1: Deepfake Feature Extraction
    - 3 second duration, 0.5s offset
    - MFCC (13), Delta, Delta-Delta
    - Stack vertically
    - Mean pooling across time -> (39,) feature vector
    """
    temp_wav = None
    ext = file_path.rsplit('.', 1)[1].lower()
    
    try:
        process_path = file_path
        if ext not in ['wav', 'mp3']:
            temp_wav = f"{file_path}_converted.wav"
            # Match PDF ffmpeg command exactly
            command = ['ffmpeg', '-y', '-i', file_path, '-vn', '-acodec', 'pcm_s16le', '-ar', '44100', '-ac', '2', temp_wav]
            subprocess.run(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True)
            process_path = temp_wav

        # Load audio: 3 second duration with 0.5 offset
        # CRITICAL FIX: Do not specify sr=16000. Let it default to 22050 as in the training notebook.
        y, sr = librosa.load(process_path, offset=0.5, duration=3.0)
        
        # Extract MFCC (13)
        mfcc = librosa.feature.mfcc(y=y, sr=sr, n_mfcc=13)
        
        # Delta and Delta-Delta
        delta_mfcc = librosa.feature.delta(mfcc)
        delta2_mfcc = librosa.feature.delta(mfcc, order=2)
        
        # Stack vertically
        stacked_features = np.vstack((mfcc, delta_mfcc, delta2_mfcc))
        
        # Mean pooling across time
        mean_features = np.mean(stacked_features, axis=1)
        
        return mean_features
        
    except Exception as e:
        logger.error(f"Error extracting deepfake features: {e}")
        return None
    finally:
        if temp_wav and os.path.exists(temp_wav):
            os.remove(temp_wav)

def extract_speaker_features(file_path):
    """
    Stage 2: Speaker Verification Feature Extraction
    - 4 second duration
    - Silence trimming (top_db=25)
    - Pre-emphasis (0.97)
    - MFCC (20) + Delta
    - Mean and Std pooling -> Concatenated vector
    """
    temp_wav = None
    ext = file_path.rsplit('.', 1)[1].lower()
    
    try:
        process_path = file_path
        if ext not in ['wav', 'mp3']:
            temp_wav = f"{file_path}_speaker_converted.wav"
            if not convert_to_wav(file_path, temp_wav):
                return None
            process_path = temp_wav

        # Load audio: 4 second duration
        y, sr = librosa.load(process_path, sr=16000, duration=4.0)
        
        # Silence removal
        y, _ = librosa.effects.trim(y, top_db=25)
        
        # Pre-emphasis filter
        y = librosa.effects.preemphasis(y, coef=0.97)
        
        # Extract MFCC
        mfcc = librosa.feature.mfcc(
            y=y, sr=sr, n_mfcc=20, n_fft=2048, hop_length=512, fmin=50, fmax=8000, lifter=22
        )
        
        # Extract delta
        delta_mfcc = librosa.feature.delta(mfcc)
        
        # Stack MFCC + delta
        stacked_features = np.vstack((mfcc, delta_mfcc))
        
        # Compute mean and std vectors
        mean_vec = np.mean(stacked_features, axis=1)
        std_vec = np.std(stacked_features, axis=1)
        
        # Concatenate mean + std
        final_features = np.concatenate((mean_vec, std_vec))
        return final_features
        
    except Exception as e:
        logger.error(f"Error extracting speaker features: {e}")
        return None
    finally:
        if temp_wav and os.path.exists(temp_wav):
            os.remove(temp_wav)

def compute_cosine_similarity(a, b):
    """Computes cosine similarity between two vectors."""
    dot_product = np.dot(a, b)
    norm_a = np.linalg.norm(a)
    norm_b = np.linalg.norm(b)
    if norm_a == 0 or norm_b == 0:
        return 0.0
    return dot_product / (norm_a * norm_b)

@app.route('/')
def index():
    return send_from_directory('dist', 'index.html')

@app.route('/analyze', methods=['POST'])
def analyze():
    # Check for suspicious file (mandatory)
    if 'suspicious' not in request.files:
        return jsonify({'error': 'Suspicious audio file is required.'}), 400
    
    suspicious_file = request.files['suspicious']
    
    # Check for reference file (optional, for Stage 2)
    reference_file = request.files.get('reference')
    
    if suspicious_file.filename == '':
        return jsonify({'error': 'No selected file for suspicious input.'}), 400
        
    if not allowed_file(suspicious_file.filename):
        return jsonify({'error': 'Invalid file format. Allowed formats: .wav, .mp3, .m4a, .opus, .webm'}), 400

    susp_filename = secure_filename(suspicious_file.filename)
    susp_path = os.path.join(UPLOAD_FOLDER, f"{uuid.uuid4().hex}_{susp_filename}")
    
    ref_path = None
    if reference_file:
        if reference_file.filename == '':
             return jsonify({'error': 'No selected file for reference input.'}), 400
        if not allowed_file(reference_file.filename):
            return jsonify({'error': 'Invalid reference file format.'}), 400
        ref_filename = secure_filename(reference_file.filename)
        ref_path = os.path.join(UPLOAD_FOLDER, f"{uuid.uuid4().hex}_{ref_filename}")
    
    try:
        # Save suspicious file
        suspicious_file.save(susp_path)
        if ref_path:
            reference_file.save(ref_path)
            
        logger.info(f"Files processed. Suspicious: {susp_path}, Reference: {ref_path}")
        
        if MODELS_LOADED:
            # --- STAGE 1: Deepfake Detection ---
            # Always run Stage 1 on suspicious audio
            df_features = extract_features(susp_path)
            if df_features is None:
                return jsonify({'error': 'Failed to process suspicious audio for deepfake detection.'}), 500
                
            features = df_features.reshape(1, -1)
            features_scaled = deepfake_scaler.transform(features)
            
            if hasattr(deepfake_model, "predict_proba"):
                probs = deepfake_model.predict_proba(features_scaled)
                real_score = float(probs[0][0] * 100)
                fake_score = float(probs[0][1] * 100)
            else:
                pred = deepfake_model.predict(features_scaled)[0]
                if pred in [1, 'REAL', 'Real', 'real']:
                    real_score = 100.0
                    fake_score = 0.0
                else:
                    real_score = 0.0
                    fake_score = 100.0
            
            if fake_score > real_score:
                deepfake_result = "FAKE"
            else:
                deepfake_result = "REAL"
            
            # If Stage 1 is FAKE, we stop here (even if reference was provided)
            # OR if no reference provided, we return Stage 1 results
            if deepfake_result == "FAKE" or not ref_path:
                return jsonify({
                    "stage": 1,
                    "deepfake_result": deepfake_result,
                    "confidence_real": round(real_score, 2),
                    "confidence_fake": round(fake_score, 2),
                    "confidence": round(fake_score if deepfake_result == "FAKE" else real_score, 2),
                    "speaker_verification": "SKIPPED" if deepfake_result == "FAKE" else "PENDING_REFERENCE"
                })
                
            # --- STAGE 2: Speaker Verification ---
            # Only if Stage 1 is REAL and Reference is provided
            susp_speaker_feats = extract_speaker_features(susp_path)
            ref_speaker_feats = extract_speaker_features(ref_path)
            
            if susp_speaker_feats is None or ref_speaker_feats is None:
                return jsonify({'error': 'Failed to process audio for speaker verification.'}), 500
                
            similarity = compute_cosine_similarity(susp_speaker_feats, ref_speaker_feats)
            speaker_match = "MATCH" if similarity >= 0.85 else "NOT MATCH"
            
            return jsonify({
                "stage": 2,
                "deepfake_result": "REAL",
                "confidence_real": round(real_score, 2),
                "confidence_fake": round(fake_score, 2),
                "confidence": round(real_score, 2),
                "speaker_similarity": round(float(similarity), 4),
                "speaker_verification": speaker_match
            })
            
        else:
            # Mock response if models are not loaded (for preview/demo purposes)
            import random
            import time
            time.sleep(1.5)
            
            # Mock Stage 1
            is_real = random.choice([True, False])
            deepfake_result = "REAL" if is_real else "FAKE"
            confidence = round(random.uniform(75.0, 99.9), 2)
            
            if deepfake_result == "FAKE" or not ref_path:
                return jsonify({
                    "stage": 1,
                    "deepfake_result": deepfake_result,
                    "confidence_real": round(100 - confidence, 2) if deepfake_result == "FAKE" else confidence,
                    "confidence_fake": confidence if deepfake_result == "FAKE" else round(100 - confidence, 2),
                    "confidence": confidence,
                    "speaker_verification": "SKIPPED" if deepfake_result == "FAKE" else "PENDING_REFERENCE"
                })
            
            # Mock Stage 2
            sim = random.uniform(0.60, 0.95)
            return jsonify({
                "stage": 2,
                "deepfake_result": "REAL",
                "confidence_real": confidence,
                "confidence_fake": round(100 - confidence, 2),
                "confidence": confidence,
                "speaker_similarity": round(sim, 4),
                "speaker_verification": "MATCH" if sim >= 0.85 else "NOT MATCH"
            })
        
    except Exception as e:
        logger.error(f"Error during analysis: {e}")
        return jsonify({'error': f'An internal error occurred: {str(e)}'}), 500
        
    finally:
        # Clean up
        if os.path.exists(susp_path):
            os.remove(susp_path)
        if ref_path and os.path.exists(ref_path):
            os.remove(ref_path)

if __name__ == '__main__':
    app.run(host='0.0.0.0', port=int(os.environ.get('PORT', 3000)))
