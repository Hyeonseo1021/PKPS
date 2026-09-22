import chromadb
from app.core.config import settings

class ChromaDBClient:
    def __init__(self):
        self.host = settings.CHROMA_HOST
        self.port = settings.CHROMA_PORT
        self.client = None
        self.collection = None

    def connect(self):
        try:
            self.client = chromadb.HttpClient(host=self.host, port=self.port)
            # Create or get the default collection for knowledge records
            self.collection = self.client.get_or_create_collection(name="knowledge_records")
            print("Connected to ChromaDB successfully!")
        except Exception as e:
            print(f"Failed to connect to ChromaDB: {e}")

    def get_collection(self):
        if not self.collection:
            self.connect()
        return self.collection

# Singleton instance
chroma_client = ChromaDBClient()
