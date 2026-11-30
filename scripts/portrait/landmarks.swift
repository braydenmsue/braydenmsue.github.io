// Print the face's jawline (faceContour) and other landmark regions as JSON, in image
// pixel coordinates with the origin at the top left. EXIF orientation is applied first.
// Usage: swift landmarks.swift <input>
import CoreImage
import Foundation
import Vision

let input = URL(fileURLWithPath: CommandLine.arguments[1])
guard let image = CIImage(contentsOf: input, options: [.applyOrientationProperty: true]) else {
  fatalError("could not read image")
}
let size = image.extent.size
let request = VNDetectFaceLandmarksRequest()
try VNImageRequestHandler(ciImage: image).perform([request])
guard let face = request.results?.first, let lm = face.landmarks else { fatalError("no face found") }

func points(_ region: VNFaceLandmarkRegion2D?) -> [[Double]] {
  guard let region else { return [] }
  return region.pointsInImage(imageSize: size).map { [Double($0.x), Double(size.height - $0.y)] }
}

let out: [String: Any] = [
  "size": [Double(size.width), Double(size.height)],
  "faceContour": points(lm.faceContour),
  "leftEye": points(lm.leftEye),
  "rightEye": points(lm.rightEye),
  "leftEyebrow": points(lm.leftEyebrow),
  "rightEyebrow": points(lm.rightEyebrow),
  "nose": points(lm.nose),
  "noseCrest": points(lm.noseCrest),
  "medianLine": points(lm.medianLine),
  "outerLips": points(lm.outerLips),
  "innerLips": points(lm.innerLips),
]
let data = try JSONSerialization.data(withJSONObject: out)
print(String(data: data, encoding: .utf8)!)
