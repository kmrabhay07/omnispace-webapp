package com.omnispace.model;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import lombok.Data;
import org.springframework.data.annotation.*;
import org.springframework.data.mongodb.core.mapping.Document;
import java.time.Instant;
import java.util.*;
@Data
@Document(collection = "design_projects")
public class DesignProject {
    @Pattern(regexp = "ft|m") private String unitSystem;
    @Pattern(regexp = "off|grid|wall|objects") private String snapMode;
    @DecimalMin("0.01") @DecimalMax("1") private Double snapStep;
    @Id private String id;
    @Version private Long version;
    @NotBlank @Size(max = 160) private String name;
    private String userId;
    private String propertyId;
    @NotNull @DecimalMin("4") @DecimalMax("100") private Double roomWidth = 20.0;
    @NotNull @DecimalMin("4") @DecimalMax("100") private Double roomHeight = 16.0;
    @NotNull @DecimalMin("6") @DecimalMax("30") private Double ceilingHeight = 10.0;
    @Pattern(regexp = "RECTANGLE") private String roomShape = "RECTANGLE";
    @NotNull @Pattern(regexp = "#[0-9A-Fa-f]{6}") private String wallColor = "#F5F5F7";
    @Pattern(regexp = "#[0-9A-Fa-f]{6}") private String floorColor = "#E2D4C3";
    @NotNull @Pattern(regexp = "WOOD|TILE|CARPET|CONCRETE") private String floorTexture = "WOOD";
    @Size(max = 700000) private String roomPhoto;
    @Size(max = 700000) private String floorPlanImage;
    @DecimalMin("0") @DecimalMax("1") private Double floorPlanOpacity;
    @Size(max = 300) @Valid private List<@NotNull FloorPlanWall> floorPlanWalls = new ArrayList<>();
    @Size(max = 300) @Valid private List<@NotNull FloorPlanOpening> floorPlanOpenings = new ArrayList<>();
    @Size(max = 60) @Valid private List<@NotNull FloorPlanRoom> floorPlanRooms = new ArrayList<>();
    /** The plan image is a picture the user uploaded, not a drawing made from the walls. */
    private Boolean floorPlanFromPicture;
    @Pattern(regexp = "NATURAL|MEDITERRANEAN|NORDIC|NIGHT") private String houseTheme;
    private Boolean autoFurnish;
    @Size(max = 100) @Valid private List<@NotNull PlacedFurniture> placedFurniture = new ArrayList<>();
    private Instant createdAt;
    private Instant updatedAt;
    @Data
    public static class FloorPlanWall {
        @NotNull @DecimalMin("0") @DecimalMax("1") private Double x1;
        @NotNull @DecimalMin("0") @DecimalMax("1") private Double z1;
        @NotNull @DecimalMin("0") @DecimalMax("1") private Double x2;
        @NotNull @DecimalMin("0") @DecimalMax("1") private Double z2;
        @NotNull @DecimalMin("0.002") @DecimalMax("0.2") private Double thickness;
    }
    /** A door or window; positions are fractions of the plan, as for walls. */
    @Data
    public static class FloorPlanOpening {
        @NotNull @DecimalMin("0") @DecimalMax("1") private Double x1;
        @NotNull @DecimalMin("0") @DecimalMax("1") private Double z1;
        @NotNull @DecimalMin("0") @DecimalMax("1") private Double x2;
        @NotNull @DecimalMin("0") @DecimalMax("1") private Double z2;
        @NotNull @Pattern(regexp = "door|window") private String kind;
        @NotNull @DecimalMin("0") @DecimalMax("0.5") private Double thickness;
        @Min(0) @Max(3) private Integer flip;
    }
    @Data
    public static class FloorPlanRoom {
        @NotNull private Integer id;
        @NotNull @Size(max = 160) private String label;
        @NotNull @DecimalMin("0") @DecimalMax("1") private Double x;
        @NotNull @DecimalMin("0") @DecimalMax("1") private Double z;
        @NotNull @DecimalMin("0") @DecimalMax("1") private Double width;
        @NotNull @DecimalMin("0") @DecimalMax("1") private Double depth;
        @NotNull @DecimalMin("0") @DecimalMax("1") private Double areaRatio;
        @NotNull @Pattern(regexp = "living|bedroom|kitchen|bath|study|hall") private String kind;
        @Size(max = 1000) @Valid private List<@NotNull PlanPoint> outline;
        @Valid private ClearArea clear;
    }
    @Data
    public static class PlanPoint {
        @NotNull @DecimalMin("0") @DecimalMax("1") private Double x;
        @NotNull @DecimalMin("0") @DecimalMax("1") private Double z;
    }
    @Data
    public static class ClearArea {
        @NotNull @DecimalMin("0") @DecimalMax("1") private Double x;
        @NotNull @DecimalMin("0") @DecimalMax("1") private Double z;
        @NotNull @DecimalMin("0") @DecimalMax("1") private Double width;
        @NotNull @DecimalMin("0") @DecimalMax("1") private Double depth;
    }
    @Data
    public static class PlacedFurniture {
        private Boolean locked;
        private Boolean hidden;
        @NotBlank @Size(max = 100) private String instanceId;
        @NotBlank @Size(max = 100) private String furnitureId;
        @NotBlank @Size(max = 160) private String name;
        @Size(max = 50) private String category;
        /** Which 3D model the 2D to 3D studio draws for this item. */
        @Size(max = 30) private String modelKind;
        @NotNull @DecimalMin("0") @DecimalMax("100") private Double x;
        @NotNull @DecimalMin("0") @DecimalMax("100") private Double y;
        @NotNull @DecimalMin("0.1") @DecimalMax("100") private Double width;
        @NotNull @DecimalMin("0.1") @DecimalMax("100") private Double height;
        @NotNull @DecimalMin("-360") @DecimalMax("360") private Double rotation;
        @Pattern(regexp = "#[0-9A-Fa-f]{6}") private String color;
        @Pattern(regexp = "TOP_DOWN|FRONT") private String viewMode;
        @Size(max = 700000) private String imageData;
    }
}
