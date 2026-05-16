<?php
/**
 * HeDiCOM — AI Service Proxy
 * Forwards requests to the Python AI service, abstracting the backend
 */

header('Content-Type: application/json');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: POST, GET, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit;
}

// AI service configuration
$aiServiceUrl = getenv('AI_SERVICE_URL') ?: 'http://localhost:8000/api/v1';
$timeout = 120; // seconds

/**
 * Forward request to AI service
 */
function proxyRequest($url, $method, $data = null, $contentType = null) {
    global $timeout;
    
    $ch = curl_init();
    curl_setopt_array($ch, [
        CURLOPT_URL => $url,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => $timeout,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_CUSTOMREQUEST => $method,
    ]);

    if ($data) {
        curl_setopt($ch, CURLOPT_POSTFIELDS, $data);
        if ($contentType) {
            curl_setopt($ch, CURLOPT_HTTPHEADER, ["Content-Type: $contentType"]);
        }
    }

    $response = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $error = curl_error($ch);
    curl_close($ch);

    return ['body' => $response, 'code' => $httpCode, 'error' => $error];
}

// Parse action from URL path
$requestUri = $_SERVER['REQUEST_URI'];
$basePath = '/Intento%20dicom/api/ai-proxy.php';
$action = trim(str_replace($basePath, '', $requestUri), '/');

// Route the request
switch ($_SERVER['REQUEST_METHOD']) {
    case 'GET':
        if ($action === 'status' || $action === '') {
            // Health check
            $result = proxyRequest("$aiServiceUrl/health", 'GET');
            if ($result['error']) {
                echo json_encode([
                    'status' => 'offline',
                    'message' => 'AI service not available',
                    'error' => $result['error']
                ]);
            } else {
                http_response_code($result['code']);
                echo $result['body'];
            }
        } elseif ($action === 'models') {
            $result = proxyRequest("$aiServiceUrl/models", 'GET');
            http_response_code($result['code'] ?: 502);
            echo $result['body'] ?: json_encode(['error' => 'Service unavailable']);
        }
        break;

    case 'POST':
        if (strpos($action, 'analyze') === 0) {
            // Forward multipart form data to AI service
            $model = str_replace('analyze/', '', $action) ?: 'chest_xray';
            
            // Re-build multipart form
            if (isset($_FILES['image'])) {
                $cfile = new CURLFile(
                    $_FILES['image']['tmp_name'],
                    $_FILES['image']['type'] ?: 'image/png',
                    $_FILES['image']['name'] ?: 'image.png'
                );
                
                $postData = ['image' => $cfile];
                
                // Add other form fields
                foreach ($_POST as $key => $value) {
                    $postData[$key] = $value;
                }
                
                $result = proxyRequest(
                    "$aiServiceUrl/analyze/$model",
                    'POST',
                    $postData
                );
                
                http_response_code($result['code'] ?: 502);
                echo $result['body'] ?: json_encode(['error' => 'AI service unavailable']);
            } else {
                http_response_code(400);
                echo json_encode(['error' => 'No image provided']);
            }
        } else {
            http_response_code(404);
            echo json_encode(['error' => 'Unknown action']);
        }
        break;

    default:
        http_response_code(405);
        echo json_encode(['error' => 'Method not allowed']);
}
