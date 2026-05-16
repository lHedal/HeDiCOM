<?php
/**
 * HeDiCOM — File Upload API
 * Handles DICOM file uploads via PHP on XAMPP
 */

header('Content-Type: application/json');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['error' => 'Method not allowed']);
    exit;
}

$uploadDir = __DIR__ . '/../uploads/';
$maxFileSize = 500 * 1024 * 1024; // 500 MB
$allowedExtensions = ['dcm', 'dicom', 'dic', 'ima', ''];

// Create upload directory
if (!is_dir($uploadDir)) {
    mkdir($uploadDir, 0755, true);
}

$response = ['success' => false, 'files' => [], 'errors' => []];

if (!isset($_FILES['files'])) {
    http_response_code(400);
    echo json_encode(['error' => 'No files uploaded']);
    exit;
}

$files = $_FILES['files'];
$fileCount = is_array($files['name']) ? count($files['name']) : 1;

for ($i = 0; $i < $fileCount; $i++) {
    $name = is_array($files['name']) ? $files['name'][$i] : $files['name'];
    $tmpName = is_array($files['tmp_name']) ? $files['tmp_name'][$i] : $files['tmp_name'];
    $size = is_array($files['size']) ? $files['size'][$i] : $files['size'];
    $error = is_array($files['error']) ? $files['error'][$i] : $files['error'];

    if ($error !== UPLOAD_ERR_OK) {
        $response['errors'][] = "Error uploading $name: code $error";
        continue;
    }

    if ($size > $maxFileSize) {
        $response['errors'][] = "$name exceeds max size";
        continue;
    }

    // Validate DICOM signature
    $handle = fopen($tmpName, 'rb');
    fseek($handle, 128);
    $magic = fread($handle, 4);
    fclose($handle);

    if ($magic !== 'DICM') {
        // Check if it's a raw DICOM without preamble (valid per spec)
        $ext = strtolower(pathinfo($name, PATHINFO_EXTENSION));
        if (!in_array($ext, $allowedExtensions)) {
            $response['errors'][] = "$name: not a valid DICOM file";
            continue;
        }
    }

    // Generate unique filename
    $uniqueName = uniqid('dcm_') . '_' . preg_replace('/[^a-zA-Z0-9._-]/', '_', $name);
    $destPath = $uploadDir . $uniqueName;

    if (move_uploaded_file($tmpName, $destPath)) {
        $response['files'][] = [
            'original' => $name,
            'stored' => $uniqueName,
            'size' => $size,
            'url' => 'uploads/' . $uniqueName
        ];
    } else {
        $response['errors'][] = "Failed to store $name";
    }
}

$response['success'] = count($response['files']) > 0;
$response['totalUploaded'] = count($response['files']);

http_response_code($response['success'] ? 200 : 400);
echo json_encode($response);
