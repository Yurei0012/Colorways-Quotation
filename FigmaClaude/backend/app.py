from flask import Flask, jsonify

app = Flask(__name__)


@app.route("/")
def home():
    return jsonify({
        "message": "Colorways backend is running!"
    })


@app.route("/api/test")
def test():
    return jsonify({
        "status": "success",
        "message": "Flask API is working!"
    })


if __name__ == "__main__":
    app.run(debug=True, port=5000)